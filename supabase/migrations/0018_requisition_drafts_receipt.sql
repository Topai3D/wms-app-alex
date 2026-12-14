-- 0018: requisition drafts and requester receipt confirmation. Re-runnable.
-- Flow: draft (only the requester sees and edits it) → submitted (= waiting for approval) → approved → partially_issued/issued
--       → the requester confirms receipt. Approval, rejection and issuing are unchanged (0006/0014).
-- Requisitions are now created only through create_requisition (the direct insert policy from 0001 is dropped).
alter table requisitions add column if not exists received_at timestamptz;
alter table requisitions add column if not exists received_by uuid references profiles;
alter table requisitions add column if not exists receipt_note text;

drop policy if exists req_create on requisitions;
-- staff see every requisition except other people's drafts
drop policy if exists req_read on requisitions;
create policy req_read on requisitions for select to authenticated
  using (requester_id=auth.uid() or (auth_role() in ('administrator','magacioner') and status<>'draft'));
drop policy if exists req_items_read on requisition_items;
create policy req_items_read on requisition_items for select to authenticated using (exists(select 1 from requisitions r where r.id=requisition_id
  and (r.requester_id=auth.uid() or (auth_role() in ('administrator','magacioner') and r.status<>'draft'))));

-- shared line check + insert, used by create and update
create or replace function req_put_items(p_id uuid, p_items jsonb) returns void
language plpgsql security definer set search_path=public as $$
declare it jsonb; q numeric;
begin
  if jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)=0 then raise exception 'Nema stavki'; end if;
  for it in select * from jsonb_array_elements(p_items) loop
    q := (it->>'qty')::numeric;
    if q is null or q<=0 then raise exception 'Količina mora biti veća od 0'; end if;
    if not exists(select 1 from products where id=(it->>'product_id')::uuid and active) then raise exception 'Proizvod nije dostupan'; end if;
    if exists(select 1 from requisition_items where requisition_id=p_id and product_id=(it->>'product_id')::uuid) then raise exception 'Proizvod je dva puta na listi'; end if;
    insert into requisition_items(requisition_id,product_id,requested,notes) values(p_id,(it->>'product_id')::uuid,q,nullif(trim(it->>'notes'),''));
  end loop;
end $$;
revoke execute on function req_put_items(uuid, jsonb) from public, anon, authenticated;

drop function if exists create_requisition(text, text, date, text, jsonb);
create or replace function create_requisition(p_department text, p_priority text, p_required date, p_reason text, p_items jsonb, p_draft boolean default false) returns uuid
language plpgsql security definer set search_path=public as $$
declare rid uuid;
begin
  if auth_role() is null or auth_role() not in ('administrator','magacioner','majstor') then raise exception 'Not authorized'; end if;
  if coalesce(p_priority,'normal') not in ('low','normal','high','urgent') then raise exception 'Nevažeći prioritet'; end if;
  insert into requisitions(department,priority,required_date,reason,status)
    values(nullif(trim(p_department),''),coalesce(p_priority,'normal'),p_required,nullif(trim(p_reason),''),
      (case when coalesce(p_draft,false) then 'draft' else 'submitted' end)::req_status) returning id into rid;
  perform req_put_items(rid, p_items);
  insert into audit_logs(action,entity,entity_id) values(case when coalesce(p_draft,false) then 'create' else 'submit' end,'requisition',rid);
  return rid;
end $$;

-- the requester edits a draft: header and the whole line list are replaced
create or replace function update_requisition(p_id uuid, p_department text, p_priority text, p_required date, p_reason text, p_items jsonb) returns void
language plpgsql security definer set search_path=public as $$
declare r requisitions;
begin
  if auth_role() is null or auth_role() not in ('administrator','magacioner','majstor') then raise exception 'Not authorized'; end if;
  select * into r from requisitions where id=p_id for update;
  if not found or r.requester_id<>auth.uid() then raise exception 'Trebovanje ne postoji'; end if;
  if r.status<>'draft' then raise exception 'Menjati se može samo nacrt'; end if;
  if coalesce(p_priority,'normal') not in ('low','normal','high','urgent') then raise exception 'Nevažeći prioritet'; end if;
  update requisitions set department=nullif(trim(p_department),''), priority=coalesce(p_priority,'normal'), required_date=p_required, reason=nullif(trim(p_reason),'') where id=p_id;
  delete from requisition_items where requisition_id=p_id;
  perform req_put_items(p_id, p_items);
  insert into audit_logs(action,entity,entity_id) values('update','requisition',p_id);
end $$;

create or replace function submit_requisition(p_id uuid) returns void
language plpgsql security definer set search_path=public as $$
declare r requisitions;
begin
  if auth_role() is null or auth_role() not in ('administrator','magacioner','majstor') then raise exception 'Not authorized'; end if;
  select * into r from requisitions where id=p_id for update;
  if not found or r.requester_id<>auth.uid() then raise exception 'Trebovanje ne postoji'; end if;
  if r.status<>'draft' then raise exception 'Trebovanje je već poslato'; end if;
  if not exists(select 1 from requisition_items where requisition_id=p_id) then raise exception 'Nema stavki'; end if;
  if exists(select 1 from requisition_items i join products p on p.id=i.product_id where i.requisition_id=p_id and not p.active) then raise exception 'Proizvod nije dostupan'; end if;
  update requisitions set status='submitted' where id=p_id;
  insert into audit_logs(action,entity,entity_id) values('submit','requisition',p_id);
end $$;

-- the requester confirms that the issued goods arrived; once, after issuing is finished (or the rest was cancelled)
create or replace function confirm_requisition_receipt(p_id uuid, p_note text default null) returns void
language plpgsql security definer set search_path=public as $$
declare r requisitions;
begin
  if auth_role() is null or auth_role() not in ('administrator','magacioner','majstor') then raise exception 'Not authorized'; end if;
  select * into r from requisitions where id=p_id for update;
  if not found or r.requester_id<>auth.uid() then raise exception 'Prijem potvrđuje samo podnosilac trebovanja'; end if;
  if r.received_at is not null then raise exception 'Prijem je već potvrđen'; end if;
  if not (r.status='issued' or (r.status='cancelled' and exists(select 1 from requisition_items where requisition_id=p_id and issued>0))) then
    raise exception 'Prijem se potvrđuje kada je roba izdata'; end if;
  update requisitions set received_at=now(), received_by=auth.uid(), receipt_note=nullif(trim(p_note),'') where id=p_id;
  insert into audit_logs(action,entity,entity_id) values('receive_confirm','requisition',p_id);
end $$;

do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname in ('create_requisition','update_requisition','submit_requisition','confirm_requisition_receipt')
  loop
    execute format('revoke execute on function %s from public, anon', f.sig);
    execute format('grant execute on function %s to authenticated', f.sig);
  end loop;
end $$;
