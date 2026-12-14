-- 0015: the administrator may also mark a delivery note as delivered (from collected or in_transit), even when a driver
-- is assigned (e.g. the driver forgot to confirm in the app). Magacioner still may not. Everything else is unchanged from 0012. Re-runnable.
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
  if p_status='delivered' and d.driver_id is not null and auth_role()='magacioner' then
    raise exception 'Isporuku može da potvrdi samo vozač kome je otpremnica dodeljena ili administrator';
  end if;
  update delivery_notes set status=p_status,
    driver_note = case when staff then driver_note else coalesce(nullif(trim(p_notes),''), driver_note) end,
    notes = case when staff then coalesce(nullif(trim(p_notes),''), notes) else notes end,
    collected_at = case when p_status='collected' then now() else collected_at end,
    collected_by = case when p_status='collected' then auth.uid() else collected_by end
  where id=p_id;
  insert into audit_logs(action,entity,entity_id,details) values('status','delivery_note',p_id,jsonb_build_object('status',p_status));
end $$;

revoke execute on function set_delivery_status(uuid, dn_status, text) from public, anon;
grant execute on function set_delivery_status(uuid, dn_status, text) to authenticated;
