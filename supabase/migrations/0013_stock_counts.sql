-- 0013: stock count (popis) workflow for the UI. Re-runnable.
-- Count lines are no longer writable from the client (0002 allowed direct insert/update/delete); everything goes through RPCs:
--   start_stock_count (staff)  one open count per warehouse, snapshot of current stock
--   set_count_item     (staff)  enter / clear the counted quantity of a line
--   add_count_item     (staff)  a product found at a location that is not on the list
--   cancel_stock_count (staff)  close without touching stock
--   apply_stock_count  (admin)  adjust stock to the counted figures (unchanged rule: relative to CURRENT stock)

drop policy if exists staff_edit on stock_count_items;
drop policy if exists staff_read on stock_count_items;
create policy staff_read on stock_count_items for select to authenticated using (auth_role() in ('administrator','magacioner'));
create index if not exists stock_count_items_count on stock_count_items(count_id);
-- skipped if old data already has two open counts for one warehouse (cancel one, then re-run); start_stock_count checks it too
do $$ begin
  if not exists(select 1 from stock_counts where status='open' group by warehouse_id having count(*)>1) then
    create unique index if not exists one_open_count_per_warehouse on stock_counts(warehouse_id) where status='open';
  end if;
end $$;

create or replace function start_stock_count(p_warehouse uuid) returns uuid language plpgsql security definer set search_path=public as $$
declare cid uuid;
begin
  perform require_staff();
  -- row lock: two people starting a count on the same warehouse at once get one count, not two
  perform 1 from warehouses where id=p_warehouse and active for update;
  if not found then raise exception 'Magacin ne postoji'; end if;
  if exists(select 1 from stock_counts where warehouse_id=p_warehouse and status='open') then
    raise exception 'Za ovaj magacin već postoji otvoren popis';
  end if;
  insert into stock_counts(warehouse_id) values(p_warehouse) returning id into cid;
  insert into stock_count_items(count_id,product_id,location_id,expected)
    select cid,b.product_id,b.location_id,b.quantity from stock_balances b
    join storage_locations l on l.id=b.location_id where l.warehouse_id=p_warehouse and b.quantity>0;
  insert into audit_logs(action,entity,entity_id) values('create','stock_count',cid);
  return cid;
end $$;

create or replace function set_count_item(p_item uuid, p_counted numeric) returns void language plpgsql security definer set search_path=public as $$
declare i stock_count_items;
begin
  perform require_staff();
  select * into i from stock_count_items where id=p_item;
  if not found then raise exception 'Stavka popisa ne postoji'; end if;
  -- share lock: apply/cancel (which take an update lock) wait for us, and we see their final status
  perform 1 from stock_counts where id=i.count_id and status='open' for share;
  if not found then raise exception 'Popis je zatvoren'; end if;
  if p_counted < 0 then raise exception 'Količina ne može biti negativna'; end if;
  update stock_count_items set counted=p_counted where id=p_item;
end $$;

create or replace function add_count_item(p_count uuid, p_product uuid, p_location uuid, p_counted numeric) returns uuid language plpgsql security definer set search_path=public as $$
declare c stock_counts; iid uuid;
begin
  perform require_staff();
  select * into c from stock_counts where id=p_count for share;
  if not found or c.status<>'open' then raise exception 'Popis je zatvoren'; end if;
  if p_counted is null or p_counted < 0 then raise exception 'Unesi prebrojanu količinu'; end if;
  if not exists(select 1 from products where id=p_product) then raise exception 'Proizvod ne postoji'; end if;
  if not exists(select 1 from storage_locations where id=p_location and warehouse_id=c.warehouse_id) then
    raise exception 'Lokacija ne pripada magacinu ovog popisa';
  end if;
  if exists(select 1 from stock_count_items where count_id=p_count and product_id=p_product and location_id=p_location) then
    raise exception 'Ovaj proizvod na toj lokaciji je već na listi popisa';
  end if;
  insert into stock_count_items(count_id,product_id,location_id,expected,counted)
    values(p_count,p_product,p_location,coalesce((select quantity from stock_balances where product_id=p_product and location_id=p_location),0),p_counted)
    returning id into iid;
  return iid;
end $$;

create or replace function cancel_stock_count(p_id uuid) returns void language plpgsql security definer set search_path=public as $$
declare c stock_counts;
begin
  perform require_staff();
  select * into c from stock_counts where id=p_id for update;
  if not found then raise exception 'Popis ne postoji'; end if;
  if c.status<>'open' then raise exception 'Popis je zatvoren'; end if;
  update stock_counts set status='cancelled' where id=p_id;
  insert into audit_logs(action,entity,entity_id) values('cancel','stock_count',p_id);
end $$;

-- Adjusts to the counted figure relative to CURRENT stock (safe if stock moved during the count).
-- Lines left empty (counted is null) are not touched.
create or replace function apply_stock_count(p_id uuid) returns void language plpgsql security definer set search_path=public as $$
declare c stock_counts; i stock_count_items; cur numeric; d numeric;
begin
  perform require_admin();
  select * into c from stock_counts where id=p_id for update;
  if not found then raise exception 'Popis ne postoji'; end if;
  if c.status<>'open' then raise exception 'Popis je zatvoren'; end if;
  if not exists(select 1 from stock_count_items where count_id=p_id and counted is not null) then
    raise exception 'Nijedna stavka nije prebrojana';
  end if;
  for i in select * from stock_count_items where count_id=p_id and counted is not null order by product_id, location_id loop
    -- lock the balance so the difference is computed against the figure we actually change
    select quantity into cur from stock_balances where product_id=i.product_id and location_id=i.location_id for update;
    d := i.counted - coalesce(cur,0);
    if d>0 then perform apply_movement(i.product_id,null,i.location_id,d,'adjustment','stock_count',p_id,'Popis');
    elsif d<0 then perform apply_movement(i.product_id,i.location_id,null,-d,'adjustment','stock_count',p_id,'Popis'); end if;
  end loop;
  update stock_counts set status='applied', applied_at=now() where id=p_id;
  insert into audit_logs(action,entity,entity_id) values('apply','stock_count',p_id);
end $$;

do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname in ('start_stock_count','set_count_item','add_count_item','cancel_stock_count','apply_stock_count')
  loop
    execute format('revoke execute on function %s from public, anon', f.sig);
    execute format('grant execute on function %s to authenticated', f.sig);
  end loop;
end $$;
