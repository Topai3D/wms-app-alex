-- 0004: manufacturers as an editable list, editable categories/warehouses/locations,
-- receipts choose a location per line, issues take stock from any warehouse. Re-runnable.

create table if not exists manufacturers(
  id uuid primary key default gen_random_uuid(),
  name text unique not null check (length(trim(name))>0));
alter table products add column if not exists manufacturer_id uuid references manufacturers(id);

-- Move the old free-text column into the list, then drop it
do $$ begin
  if exists(select 1 from information_schema.columns where table_schema='public' and table_name='products' and column_name='manufacturer') then
    insert into manufacturers(name) select distinct trim(manufacturer) from products where coalesce(trim(manufacturer),'')<>'' on conflict(name) do nothing;
    update products p set manufacturer_id=m.id from manufacturers m where p.manufacturer_id is null and m.name=trim(p.manufacturer);
    alter table products drop column manufacturer;
  end if;
end $$;

alter table manufacturers enable row level security;
drop policy if exists read_all on manufacturers;
create policy read_all on manufacturers for select to authenticated using (true);
drop policy if exists staff_write on manufacturers;
create policy staff_write on manufacturers for all to authenticated
  using (auth_role() in ('administrator','magacioner')) with check (auth_role() in ('administrator','magacioner'));
drop policy if exists staff_write on product_categories;
create policy staff_write on product_categories for all to authenticated
  using (auth_role() in ('administrator','magacioner')) with check (auth_role() in ('administrator','magacioner'));
drop policy if exists staff_write on warehouses;
create policy staff_write on warehouses for all to authenticated
  using (auth_role() in ('administrator','magacioner')) with check (auth_role() in ('administrator','magacioner'));

-- A receipt/issue can now span warehouses: header warehouse is set only when all lines share one
alter table goods_receipts alter column warehouse_id drop not null;
alter table outgoing_transactions alter column warehouse_id drop not null;

drop function if exists receive_goods(uuid,text,jsonb);
-- p_items: [{sku,name,manufacturer_id,category_id,location_id,unit,dimensions,image_url,qty}]
create or replace function receive_goods(p_supplier text, p_items jsonb) returns uuid
language plpgsql security definer set search_path=public as $$
declare rid uuid; it jsonb; pid uuid; loc uuid; mid uuid; cid uuid; q numeric;
begin
  perform require_staff();
  if jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)=0 then raise exception 'Nema stavki'; end if;
  insert into goods_receipts(supplier,status,confirmed_at) values(coalesce(trim(p_supplier),''),'confirmed',now()) returning id into rid;
  for it in select * from jsonb_array_elements(p_items) loop
    q := (it->>'qty')::numeric;
    if q is null or q<=0 then raise exception 'Količina mora biti veća od 0'; end if;
    if coalesce(trim(it->>'name'),'')='' or coalesce(trim(it->>'sku'),'')='' or coalesce(trim(it->>'unit'),'')='' or coalesce(it->>'manufacturer_id','')=''
      then raise exception 'Obavezna polja: naziv, šifra, proizvođač, JM'; end if;
    loc := nullif(it->>'location_id','')::uuid;
    if loc is null or not exists(select 1 from storage_locations where id=loc and active) then raise exception 'Izaberite lokaciju'; end if;
    mid := (it->>'manufacturer_id')::uuid;
    cid := nullif(it->>'category_id','')::uuid;
    insert into products(sku,name,manufacturer_id,category_id,unit,dimensions,image_url)
      values(trim(it->>'sku'),trim(it->>'name'),mid,cid,trim(it->>'unit'),nullif(trim(it->>'dimensions'),''),nullif(it->>'image_url',''))
      on conflict(sku) do update set updated_at=now(),
        manufacturer_id=coalesce(products.manufacturer_id,excluded.manufacturer_id),
        category_id=coalesce(products.category_id,excluded.category_id),
        dimensions=coalesce(products.dimensions,excluded.dimensions),
        image_url=coalesce(products.image_url,excluded.image_url)
      returning id into pid;
    insert into goods_receipt_items(receipt_id,product_id,location_id,quantity) values(rid,pid,loc,q);
    perform apply_movement(pid,null,loc,q,'receipt','goods_receipt',rid);
  end loop;
  update goods_receipts set warehouse_id=(
    select (array_agg(l.warehouse_id))[1] from goods_receipt_items i join storage_locations l on l.id=i.location_id
    where i.receipt_id=rid having count(distinct l.warehouse_id)=1) where id=rid;
  insert into audit_logs(action,entity,entity_id) values('receive','goods_receipt',rid);
  return rid;
end $$;

drop function if exists issue_goods(uuid,text,text,jsonb);
-- p_items: [{product_id, qty}] — takes stock from the locations holding the most first (any warehouse); all-or-nothing
create or replace function issue_goods(p_recipient text, p_reason text, p_items jsonb) returns uuid
language plpgsql security definer set search_path=public as $$
declare oid uuid; it jsonb; pid uuid; need numeric; b record; take numeric;
begin
  perform require_staff();
  if jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)=0 then raise exception 'Nema stavki'; end if;
  insert into outgoing_transactions(recipient,reason,status,confirmed_at)
    values(nullif(trim(p_recipient),''),nullif(trim(p_reason),''),'confirmed',now()) returning id into oid;
  for it in select * from jsonb_array_elements(p_items) loop
    pid := (it->>'product_id')::uuid; need := (it->>'qty')::numeric;
    if need is null or need<=0 then raise exception 'Količina mora biti veća od 0'; end if;
    for b in select sb.location_id, sb.quantity from stock_balances sb
             where sb.product_id=pid and sb.quantity>0 order by sb.quantity desc for update of sb loop
      exit when need<=0;
      take := least(b.quantity, need);
      insert into outgoing_transaction_items(outgoing_id,product_id,location_id,quantity) values(oid,pid,b.location_id,take);
      perform apply_movement(pid,b.location_id,null,take,'issue','outgoing',oid);
      need := need-take;
    end loop;
    if need>0 then raise exception 'Nedovoljno zaliha za proizvod %', (select sku from products where id=pid); end if;
  end loop;
  update outgoing_transactions set warehouse_id=(
    select (array_agg(l.warehouse_id))[1] from outgoing_transaction_items i join storage_locations l on l.id=i.location_id
    where i.outgoing_id=oid having count(distinct l.warehouse_id)=1) where id=oid;
  insert into audit_logs(action,entity,entity_id) values('issue','outgoing',oid);
  return oid;
end $$;
