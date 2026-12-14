-- 0008: ledger history view + safer reversal. Re-runnable.

-- Flat, filterable ledger. security_invoker: the caller's own RLS applies (only staff can read stock_movements).
drop view if exists movement_history;
create view movement_history with (security_invoker = true) as
select m.id, m.created_at, m.type, m.quantity, m.reason, m.doc_type, m.doc_id, m.reverses,
  (select r.id from stock_movements r where r.reverses = m.id) as reversed_by,
  case m.doc_type
    when 'goods_receipt' then (select number from goods_receipts where id = m.doc_id)
    when 'outgoing'      then (select number from outgoing_transactions where id = m.doc_id)
    when 'requisition'   then (select number from requisitions where id = m.doc_id)
    when 'stock_count'   then (select number from stock_counts where id = m.doc_id)
    else null end as doc_number,
  p.id as product_id, p.sku, p.name as product_name, p.unit,
  m.from_location as from_location_id, lf.code as from_code, lf.warehouse_id as from_warehouse_id,
  m.to_location as to_location_id, lt.code as to_code, lt.warehouse_id as to_warehouse_id,
  m.user_id, u.full_name as user_name
from stock_movements m
join products p on p.id = m.product_id
left join storage_locations lf on lf.id = m.from_location
left join storage_locations lt on lt.id = m.to_location
left join profiles u on u.id = m.user_id;
revoke all on movement_history from anon, public;
grant select on movement_history to authenticated;

create index if not exists stock_movements_created_idx on stock_movements(created_at desc, id desc);
create index if not exists stock_movements_product_idx on stock_movements(product_id);

-- Reversal: admin only, reason required. Requisition issues are refused: reversing the stock alone would leave the
-- requisition's "issued" counter wrong, so those must not be silently "undone" from the ledger.
create or replace function reverse_movement(p_id uuid, p_reason text) returns uuid
language plpgsql security definer set search_path=public as $$
declare m stock_movements;
begin
  perform require_admin();
  if coalesce(trim(p_reason),'')='' then raise exception 'Razlog storna je obavezan'; end if;
  select * into m from stock_movements where id=p_id;
  if not found then raise exception 'Kretanje ne postoji'; end if;
  if m.type='reversal' then raise exception 'Storno se ne može stornirati'; end if;
  if m.doc_type='requisition' then raise exception 'Izdavanje po trebovanju se ne može stornirati odavde'; end if;
  if exists(select 1 from stock_movements where reverses=p_id) then raise exception 'Kretanje je već stornirano'; end if;
  insert into audit_logs(action,entity,entity_id,details) values('reverse','stock_movement',p_id,jsonb_build_object('reason',trim(p_reason)));
  return apply_movement(m.product_id,m.to_location,m.from_location,m.quantity,'reversal',m.doc_type,m.doc_id,trim(p_reason),m.id);
end $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='reverse_movement'
  loop
    execute format('revoke execute on function %s from public, anon', f.sig);
    execute format('grant execute on function %s to authenticated', f.sig);
  end loop;
end $$;
