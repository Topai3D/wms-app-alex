-- 0006: requisition workflow (create, approve, reject, cancel, issue). Re-runnable.
alter table requisitions add column if not exists decision_note text;

-- Atomic: header + lines in one call. Mechanics, warehouse workers and admins may request.
create or replace function create_requisition(p_department text, p_priority text, p_required date, p_reason text, p_items jsonb) returns uuid
language plpgsql security definer set search_path=public as $$
declare rid uuid; it jsonb; q numeric;
begin
  if auth_role() is null or auth_role() not in ('administrator','magacioner','majstor') then raise exception 'Not authorized'; end if;
  if jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)=0 then raise exception 'Nema stavki'; end if;
  if coalesce(p_priority,'normal') not in ('low','normal','high','urgent') then raise exception 'Nevažeći prioritet'; end if;
  insert into requisitions(department,priority,required_date,reason,status)
    values(nullif(trim(p_department),''),coalesce(p_priority,'normal'),p_required,nullif(trim(p_reason),''),'submitted') returning id into rid;
  for it in select * from jsonb_array_elements(p_items) loop
    q := (it->>'qty')::numeric;
    if q is null or q<=0 then raise exception 'Količina mora biti veća od 0'; end if;
    if not exists(select 1 from products where id=(it->>'product_id')::uuid and active) then raise exception 'Proizvod nije dostupan'; end if;
    insert into requisition_items(requisition_id,product_id,requested,notes)
      values(rid,(it->>'product_id')::uuid,q,nullif(trim(it->>'notes'),''));
  end loop;
  insert into audit_logs(action,entity,entity_id) values('submit','requisition',rid);
  return rid;
end $$;

-- p_lines: [{item_id, approved}] — approved is capped at requested; at least one line must stay > 0
create or replace function approve_requisition(p_id uuid, p_lines jsonb) returns void
language plpgsql security definer set search_path=public as $$
declare r requisitions; l jsonb; a numeric;
begin
  perform require_staff();
  select * into r from requisitions where id=p_id for update;
  if not found then raise exception 'Trebovanje ne postoji'; end if;
  if r.status not in ('submitted','pending_approval') then raise exception 'Trebovanje nije na čekanju'; end if;
  if r.requester_id=auth.uid() and auth_role()<>'administrator' then raise exception 'Ne možeš da odobriš sopstveno trebovanje'; end if;
  for l in select * from jsonb_array_elements(p_lines) loop
    a := (l->>'approved')::numeric;
    if a is null or a<0 then raise exception 'Neispravna odobrena količina'; end if;
    update requisition_items set approved=least(a, requested) where id=(l->>'item_id')::uuid and requisition_id=p_id;
  end loop;
  if not exists(select 1 from requisition_items where requisition_id=p_id and approved>0) then
    raise exception 'Odobri bar jednu stavku ili odbij trebovanje'; end if;
  update requisitions set status='approved', approved_by=auth.uid() where id=p_id;
  insert into audit_logs(action,entity,entity_id,details) values('approve','requisition',p_id,p_lines);
end $$;

create or replace function reject_requisition(p_id uuid, p_note text) returns void
language plpgsql security definer set search_path=public as $$
declare r requisitions;
begin
  perform require_staff();
  select * into r from requisitions where id=p_id for update;
  if not found then raise exception 'Trebovanje ne postoji'; end if;
  if r.status not in ('submitted','pending_approval') then raise exception 'Trebovanje nije na čekanju'; end if;
  update requisitions set status='rejected', approved_by=auth.uid(), decision_note=nullif(trim(p_note),'') where id=p_id;
  insert into audit_logs(action,entity,entity_id) values('reject','requisition',p_id);
end $$;

-- Requester: only while still waiting. Staff: also after approval / partial issue (issued stock stays issued).
create or replace function cancel_requisition(p_id uuid, p_note text default null) returns void
language plpgsql security definer set search_path=public as $$
declare r requisitions; staff boolean;
begin
  if auth_role() is null or auth_role() not in ('administrator','magacioner','majstor') then raise exception 'Not authorized'; end if;
  staff := auth_role() in ('administrator','magacioner');
  select * into r from requisitions where id=p_id for update;
  if not found then raise exception 'Trebovanje ne postoji'; end if;
  if not staff and r.requester_id<>auth.uid() then raise exception 'Not authorized'; end if;
  if r.status in ('issued','rejected','cancelled') then raise exception 'Trebovanje je već zatvoreno'; end if;
  if not staff and r.status not in ('draft','submitted','pending_approval') then raise exception 'Odobreno trebovanje može da otkaže samo magacioner'; end if;
  update requisitions set status='cancelled', decision_note=coalesce(nullif(trim(p_note),''), decision_note) where id=p_id;
  insert into audit_logs(action,entity,entity_id) values('cancel','requisition',p_id);
end $$;

-- p_lines: [{item_id, qty, location_id?}] — no location_id = take from the locations holding the most.
-- Every issuance also creates a confirmed outgoing transaction linked to the requisition (shows in "Izdavanje robe").
drop function if exists issue_requisition(uuid,jsonb);
create or replace function issue_requisition(p_id uuid, p_lines jsonb) returns uuid
language plpgsql security definer set search_path=public as $$
declare r requisitions; l jsonb; it requisition_items; q numeric; need numeric; loc uuid; b record; take numeric; oid uuid; req_name text;
begin
  perform require_staff();
  select * into r from requisitions where id=p_id for update;
  if not found then raise exception 'Trebovanje ne postoji'; end if;
  if r.status not in ('approved','partially_issued') then raise exception 'Trebovanje se ne može izdati'; end if;
  if jsonb_typeof(p_lines)<>'array' or jsonb_array_length(p_lines)=0 then raise exception 'Nema stavki za izdavanje'; end if;
  select full_name into req_name from profiles where id=r.requester_id;
  insert into outgoing_transactions(requisition_id,recipient,reason,status,confirmed_at)
    values(p_id, coalesce(req_name,'') || coalesce(' / '||r.department,''), 'Trebovanje '||r.number, 'confirmed', now()) returning id into oid;
  for l in select * from jsonb_array_elements(p_lines) loop
    q := (l->>'qty')::numeric;
    if q is null or q<=0 then raise exception 'Količina mora biti veća od 0'; end if;
    select * into it from requisition_items where id=(l->>'item_id')::uuid and requisition_id=p_id for update;
    if not found then raise exception 'Stavka ne pripada trebovanju'; end if;
    if it.issued+q>it.approved then raise exception 'Količina prelazi odobrenu'; end if;
    loc := nullif(l->>'location_id','')::uuid;
    need := q;
    for b in select sb.location_id, sb.quantity from stock_balances sb
             where sb.product_id=it.product_id and sb.quantity>0 and (loc is null or sb.location_id=loc)
             order by sb.quantity desc for update of sb loop
      exit when need<=0;
      take := least(b.quantity, need);
      insert into outgoing_transaction_items(outgoing_id,product_id,location_id,quantity) values(oid,it.product_id,b.location_id,take);
      perform apply_movement(it.product_id,b.location_id,null,take,'issue','requisition',p_id);
      need := need-take;
    end loop;
    if need>0 then raise exception 'Nedovoljno zaliha za proizvod %', (select sku from products where id=it.product_id); end if;
    update requisition_items set issued=issued+q where id=it.id;
  end loop;
  update requisitions set status = (case when exists(select 1 from requisition_items where requisition_id=p_id and issued<approved)
    then 'partially_issued' else 'issued' end)::req_status where id=p_id;
  insert into audit_logs(action,entity,entity_id,details) values('issue','requisition',p_id,p_lines);
  return oid;
end $$;

do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname in ('create_requisition','approve_requisition','reject_requisition','cancel_requisition','issue_requisition')
  loop
    execute format('revoke execute on function %s from public, anon', f.sig);
    execute format('grant execute on function %s to authenticated', f.sig);
  end loop;
end $$;
