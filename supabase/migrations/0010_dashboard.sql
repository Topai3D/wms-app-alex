-- 0010: dashboard numbers in one call. Staff only. Re-runnable.
-- p_days: chart/ranking window (7..90 local days). p_day_start: start of "today" in the user's time zone. p_tz: IANA zone name.
create or replace function dashboard_stats(p_days int, p_day_start timestamptz, p_tz text) returns jsonb
language plpgsql stable security definer set search_path=public as $$
declare d int := least(greatest(coalesce(p_days,30),1),90); from_day date; from_ts timestamptz; res jsonb;
begin
  perform require_staff();
  from_day := (now() at time zone p_tz)::date - (d-1);
  from_ts  := from_day::timestamp at time zone p_tz;
  select jsonb_build_object(
    'active_products', (select count(*) from products where active),
    'stock_by_unit', coalesce((select jsonb_agg(jsonb_build_object('unit',unit,'qty',q) order by unit)
        from (select p.unit, sum(b.quantity) q from stock_balances b join products p on p.id=b.product_id where p.active group by p.unit having sum(b.quantity)>0) s), '[]'::jsonb),
    'low_stock', (select count(*) from products p where p.active and p.min_stock>0
        and coalesce((select sum(quantity) from stock_balances where product_id=p.id),0) < p.min_stock),
    'receipts_today', (select count(*) from goods_receipts where status='confirmed' and confirmed_at >= p_day_start),
    'issues_today', (select count(*) from outgoing_transactions where status='confirmed' and confirmed_at >= p_day_start),
    'pending_requisitions', (select count(*) from requisitions where status in ('submitted','pending_approval')),
    'awaiting_issue', (select count(*) from requisitions where status in ('approved','partially_issued')),
    'deliveries_ready', (select count(*) from delivery_notes where status='ready'),
    'deliveries_active', (select count(*) from delivery_notes where status in ('collected','in_transit')),
    'frequent', coalesce((select jsonb_agg(jsonb_build_object('sku',sku,'name',name,'unit',unit,'requisitions',reqs,'qty',qty) order by reqs desc, qty desc, name)
        from (select p.sku, p.name, p.unit, count(distinct ri.requisition_id) reqs, sum(ri.requested) qty
              from requisition_items ri join requisitions r on r.id=ri.requisition_id join products p on p.id=ri.product_id
              where r.created_at >= from_ts and r.status not in ('draft','cancelled','rejected')
              group by p.id order by count(distinct ri.requisition_id) desc, sum(ri.requested) desc, p.name limit 5) f), '[]'::jsonb),
    'daily', (select jsonb_agg(jsonb_build_object('day', to_char(g.day,'YYYY-MM-DD'),
        'receipts', (select count(*) from stock_movements m where m.type='receipt' and (m.created_at at time zone p_tz)::date = g.day),
        'issues',   (select count(*) from stock_movements m where m.type='issue'   and (m.created_at at time zone p_tz)::date = g.day)) order by g.day)
        from (select generate_series(from_day, (now() at time zone p_tz)::date, interval '1 day')::date as day) g)
  ) into res;
  return res;
end $$;
revoke execute on function dashboard_stats(int, timestamptz, text) from public, anon;
grant execute on function dashboard_stats(int, timestamptz, text) to authenticated;
