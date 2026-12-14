-- 0007: delivery notes (otpremnice). Never touch stock. Re-runnable.
alter table delivery_notes add column if not exists prepared_by_name text,
  add column if not exists driver_name text,
  add column if not exists driver_note text;

-- Creation and status changes only through the functions below (no direct writes from the browser)
drop policy if exists staff_all on delivery_notes;
drop policy if exists staff_all on delivery_note_items;
drop policy if exists staff_read on delivery_notes;
drop policy if exists staff_read on delivery_note_items;
create policy staff_read on delivery_notes for select to authenticated using (auth_role() in ('administrator','magacioner'));
create policy staff_read on delivery_note_items for select to authenticated using (auth_role() in ('administrator','magacioner'));

-- p_items: [{product_id, qty}]. A note only documents a shipment: stock is changed by Izdavanje/Trebovanje, never here.
create or replace function create_delivery_note(p_recipient text, p_driver uuid, p_vehicle text, p_requisition uuid, p_outgoing uuid,
  p_notes text, p_ready boolean, p_items jsonb) returns uuid
language plpgsql security definer set search_path=public as $$
declare nid uuid; it jsonb; q numeric; dn text; pn text;
begin
  perform require_staff();
  if coalesce(trim(p_recipient),'')='' then raise exception 'Primalac je obavezan'; end if;
  if jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)=0 then raise exception 'Nema stavki'; end if;
  if p_driver is not null then
    select full_name into dn from profiles where id=p_driver and role='vozac' and active;
    if not found then raise exception 'Izabrani korisnik nije aktivan vozač'; end if;
  end if;
  if p_requisition is not null and not exists(select 1 from requisitions where id=p_requisition) then raise exception 'Trebovanje ne postoji'; end if;
  if p_outgoing is not null and not exists(select 1 from outgoing_transactions where id=p_outgoing) then raise exception 'Izdavanje ne postoji'; end if;
  select full_name into pn from profiles where id=auth.uid();
  insert into delivery_notes(recipient,driver_id,driver_name,vehicle_reg,requisition_id,outgoing_id,notes,status,prepared_by_name)
    values(trim(p_recipient),p_driver,dn,nullif(trim(p_vehicle),''),p_requisition,p_outgoing,nullif(trim(p_notes),''),
           (case when coalesce(p_ready,false) then 'ready' else 'draft' end)::dn_status,pn) returning id into nid;
  for it in select * from jsonb_array_elements(p_items) loop
    q := (it->>'qty')::numeric;
    if q is null or q<=0 then raise exception 'Količina mora biti veća od 0'; end if;
    if not exists(select 1 from products where id=(it->>'product_id')::uuid) then raise exception 'Proizvod ne postoji'; end if;
    insert into delivery_note_items(delivery_note_id,product_id,quantity) values(nid,(it->>'product_id')::uuid,q);
  end loop;
  insert into audit_logs(action,entity,entity_id) values('create','delivery_note',nid);
  return nid;
end $$;

-- Allowed moves: draft→ready|cancelled · ready→collected|cancelled · collected→in_transit|delivered|cancelled · in_transit→delivered|cancelled
-- Driver (own notes only): ready→collected, collected→in_transit|delivered, in_transit→delivered. Driver's text goes to driver_note.
create or replace function set_delivery_status(p_id uuid, p_status dn_status, p_notes text default null)
returns void language plpgsql security definer set search_path=public as $$
declare d delivery_notes; staff boolean; ok boolean;
begin
  if auth_role() is null then raise exception 'Not authorized'; end if;
  staff := auth_role() in ('administrator','magacioner');
  select * into d from delivery_notes where id=p_id for update;
  if not found then raise exception 'Otpremnica ne postoji'; end if;
  if not staff and not (auth_role()='vozac' and d.driver_id=auth.uid()) then raise exception 'Not authorized'; end if;
  ok := case d.status
    when 'draft' then p_status in ('ready','cancelled')
    when 'ready' then p_status in ('collected','cancelled')
    when 'collected' then p_status in ('in_transit','delivered','cancelled')
    when 'in_transit' then p_status in ('delivered','cancelled')
    else false end;
  if not ok then raise exception 'Nedozvoljena promena statusa (% → %)', d.status, p_status; end if;
  if not staff and p_status in ('ready','cancelled') then raise exception 'Not authorized'; end if;
  update delivery_notes set status=p_status,
    driver_note = case when staff then driver_note else coalesce(nullif(trim(p_notes),''), driver_note) end,
    notes = case when staff then coalesce(nullif(trim(p_notes),''), notes) else notes end,
    collected_at = case when p_status='collected' then now() else collected_at end,
    collected_by = case when p_status='collected' then auth.uid() else collected_by end
  where id=p_id;
  insert into audit_logs(action,entity,entity_id,details) values('status','delivery_note',p_id,jsonb_build_object('status',p_status));
end $$;

do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname in ('create_delivery_note','set_delivery_status')
  loop
    execute format('revoke execute on function %s from public, anon', f.sig);
    execute format('grant execute on function %s to authenticated', f.sig);
  end loop;
end $$;
