-- 0014: magacioner may approve own requisitions (he is responsible for the warehouse). Re-runnable.
-- Approval stays staff-only (require_staff): majstor and vozac still cannot approve anything.
-- Same as 0006 without the "own requisition" check.
-- p_lines: [{item_id, approved}] — approved is capped at requested; at least one line must stay > 0
create or replace function approve_requisition(p_id uuid, p_lines jsonb) returns void
language plpgsql security definer set search_path=public as $$
declare r requisitions; l jsonb; a numeric;
begin
  perform require_staff();
  select * into r from requisitions where id=p_id for update;
  if not found then raise exception 'Trebovanje ne postoji'; end if;
  if r.status not in ('submitted','pending_approval') then raise exception 'Trebovanje nije na čekanju'; end if;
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

revoke execute on function approve_requisition(uuid, jsonb) from public, anon;
grant execute on function approve_requisition(uuid, jsonb) to authenticated;
