-- 0011: reports (Izveštaji). Read-only aggregation for staff; nothing here changes stock. Re-runnable.
-- Every function: require_staff() first, security definer, execute revoked from public/anon and granted to authenticated.
-- Text search: case-insensitive "contains" on name, SKU or barcode; % _ \ in the user's text are matched literally.

create or replace function report_like(p_q text) returns text language sql immutable set search_path=public as $$
  select case when coalesce(trim(p_q),'')='' then null
    else '%'||replace(replace(replace(trim(p_q),'\','\\'),'%','\%'),'_','\_')||'%' end $$;

-- 1) Current stock by product and location. One row per product x location with stock.
-- p_only_in_stock=false also lists active products that have no stock anywhere (location columns null, quantity 0).
-- product_total: the product's stock in ALL locations (ignores the place filter), for comparison with min_stock.
create or replace function report_stock(p_warehouse uuid default null, p_location uuid default null, p_category uuid default null,
  p_q text default null, p_only_in_stock boolean default true)
returns table(product_id uuid, sku text, name text, category text, unit text, warehouse_code text, warehouse_name text,
  location_code text, quantity numeric, product_total numeric, min_stock numeric)
language plpgsql stable security definer set search_path=public as $$
#variable_conflict use_column
declare q text := report_like(p_q);
begin
  perform require_staff();
  return query
  with tot as (select b.product_id, sum(b.quantity) as total from stock_balances b group by b.product_id)
  select p.id, p.sku, p.name, c.name, p.unit, w.code, w.name, l.code, b.quantity, coalesce(tot.total,0), p.min_stock
  from stock_balances b
  join products p on p.id=b.product_id
  join storage_locations l on l.id=b.location_id
  join warehouses w on w.id=l.warehouse_id
  left join product_categories c on c.id=p.category_id
  left join tot on tot.product_id=p.id
  where b.quantity>0
    and (p_warehouse is null or l.warehouse_id=p_warehouse)
    and (p_location is null or l.id=p_location)
    and (p_category is null or p.category_id=p_category)
    and (q is null or p.name ilike q or p.sku ilike q or p.barcode ilike q)
  union all
  select p.id, p.sku, p.name, c.name, p.unit, null, null, null, 0::numeric, 0::numeric, p.min_stock
  from products p left join product_categories c on c.id=p.category_id
  where not p_only_in_stock and p.active and p_warehouse is null and p_location is null
    and not exists(select 1 from stock_balances b where b.product_id=p.id and b.quantity>0)
    and (p_category is null or p.category_id=p_category)
    and (q is null or p.name ilike q or p.sku ilike q or p.barcode ilike q)
  order by 3, 2, 8 nulls last;
end $$;

-- 2) Low stock: active products with a minimum set whose total stock (all locations) is below it. Same rule as dashboard_stats.
-- locations: where the remaining stock sits, [{"code":"MAG1-A-01","qty":3}, ...].
create or replace function report_low_stock(p_category uuid default null, p_q text default null)
returns table(product_id uuid, sku text, name text, category text, unit text, min_stock numeric, stock numeric, shortage numeric, locations jsonb)
language plpgsql stable security definer set search_path=public as $$
#variable_conflict use_column
declare q text := report_like(p_q);
begin
  perform require_staff();
  return query
  select p.id, p.sku, p.name, c.name, p.unit, p.min_stock, s.stock, p.min_stock - s.stock,
    (select coalesce(jsonb_agg(jsonb_build_object('code',l.code,'qty',b.quantity) order by l.code),'[]'::jsonb)
       from stock_balances b join storage_locations l on l.id=b.location_id where b.product_id=p.id and b.quantity>0)
  from products p
  left join product_categories c on c.id=p.category_id
  cross join lateral (select coalesce(sum(b.quantity),0) as stock from stock_balances b where b.product_id=p.id) s
  where p.active and p.min_stock>0 and s.stock < p.min_stock
    and (p_category is null or p.category_id=p_category)
    and (q is null or p.name ilike q or p.sku ilike q or p.barcode ilike q)
  order by s.stock / p.min_stock, p.name;
end $$;

-- 3) Movements by period: per product, quantity received and issued between two local days (inclusive, in p_tz).
-- A reversal counts against the kind of movement it reverses, on the day of the reversal, so totals match the ledger.
-- Transfers, adjustments and returns are not receipts or issues and are left out. p_warehouse: the location the goods entered or left.
create or replace function report_movements(p_from date, p_to date, p_tz text default 'Europe/Belgrade',
  p_warehouse uuid default null, p_category uuid default null, p_q text default null)
returns table(product_id uuid, sku text, name text, category text, unit text, receipts numeric, issues numeric, net numeric,
  receipt_lines bigint, issue_lines bigint)
language plpgsql stable security definer set search_path=public as $$
#variable_conflict use_column
declare q text := report_like(p_q); from_ts timestamptz; to_ts timestamptz;
begin
  perform require_staff();
  if p_from is null or p_to is null then raise exception 'Izaberi period (od i do)'; end if;
  if p_from > p_to then raise exception 'Početni datum je posle krajnjeg'; end if;
  from_ts := p_from::timestamp at time zone p_tz;
  to_ts := (p_to + 1)::timestamp at time zone p_tz;
  return query
  with m as (
    select m.product_id, coalesce(m.to_location, m.from_location) as loc, m.quantity,
      case when m.type='reversal' then o.type else m.type end as kind,
      case when m.type='reversal' then -1 else 1 end as sgn
    from stock_movements m left join stock_movements o on o.id=m.reverses
    where m.created_at >= from_ts and m.created_at < to_ts and m.type in ('receipt','issue','reversal'))
  select p.id, p.sku, p.name, c.name, p.unit,
    coalesce(sum(m.sgn*m.quantity) filter (where m.kind='receipt'),0),
    coalesce(sum(m.sgn*m.quantity) filter (where m.kind='issue'),0),
    coalesce(sum(m.sgn*m.quantity) filter (where m.kind='receipt'),0) - coalesce(sum(m.sgn*m.quantity) filter (where m.kind='issue'),0),
    count(*) filter (where m.kind='receipt' and m.sgn=1),
    count(*) filter (where m.kind='issue' and m.sgn=1)
  from m
  join products p on p.id=m.product_id
  join storage_locations l on l.id=m.loc
  left join product_categories c on c.id=p.category_id
  where m.kind in ('receipt','issue')
    and (p_warehouse is null or l.warehouse_id=p_warehouse)
    and (p_category is null or p.category_id=p_category)
    and (q is null or p.name ilike q or p.sku ilike q or p.barcode ilike q)
  group by p.id, c.name
  order by p.name, p.sku;
end $$;

-- 4) Requisitions by status and department, created between two local days (inclusive, in p_tz).
-- department null = requisitions without one. p_department: case-insensitive "contains".
-- Line quantities are not summed: lines have different units. lines_to_issue: lines approved but not yet fully issued.
create or replace function report_requisitions(p_from date, p_to date, p_tz text default 'Europe/Belgrade',
  p_status text default null, p_department text default null)
returns table(department text, status text, requisitions bigint, lines bigint, lines_to_issue bigint, first_at timestamptz, last_at timestamptz)
language plpgsql stable security definer set search_path=public as $$
#variable_conflict use_column
declare d text := report_like(p_department); st req_status; from_ts timestamptz; to_ts timestamptz;
begin
  perform require_staff();
  if p_from is null or p_to is null then raise exception 'Izaberi period (od i do)'; end if;
  if p_from > p_to then raise exception 'Početni datum je posle krajnjeg'; end if;
  st := nullif(trim(p_status),'')::req_status;
  from_ts := p_from::timestamp at time zone p_tz;
  to_ts := (p_to + 1)::timestamp at time zone p_tz;
  return query
  select r.department, r.status::text, count(*),
    coalesce(sum(i.n),0)::bigint, coalesce(sum(i.n_open),0)::bigint, min(r.created_at), max(r.created_at)
  from requisitions r
  cross join lateral (select count(*) as n, count(*) filter (where ri.issued < ri.approved) as n_open
                      from requisition_items ri where ri.requisition_id=r.id) i
  where r.created_at >= from_ts and r.created_at < to_ts
    and (st is null or r.status=st)
    and (d is null or r.department ilike d)
  group by r.department, r.status
  order by r.department nulls last, r.status;
end $$;

do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname in ('report_stock','report_low_stock','report_movements','report_requisitions')
  loop
    execute format('revoke execute on function %s from public, anon', f.sig);
    execute format('grant execute on function %s to authenticated', f.sig);
  end loop;
end $$;
-- helper only used inside the reports
revoke execute on function report_like(text) from public, anon, authenticated;
