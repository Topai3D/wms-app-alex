-- 0005: edit/delete product, optional manufacturer on receipt, role-check fix. Re-runnable.

-- FIX: a NULL role (not signed in, or deactivated account) used to slip through "role not in (...)" checks.
create or replace function require_staff() returns void language plpgsql stable security definer set search_path=public as $$
begin if auth_role() is null or auth_role() not in ('administrator','magacioner') then raise exception 'Not authorized'; end if; end $$;
create or replace function require_admin() returns void language plpgsql stable security definer set search_path=public as $$
begin if auth_role() is null or auth_role()<>'administrator' then raise exception 'Administrator only'; end if; end $$;

-- Manufacturer is now optional; receiving an archived product's SKU brings it back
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
    if coalesce(trim(it->>'name'),'')='' or coalesce(trim(it->>'sku'),'')='' or coalesce(trim(it->>'unit'),'')=''
      then raise exception 'Obavezna polja: naziv, šifra, JM'; end if;
    loc := nullif(it->>'location_id','')::uuid;
    if loc is null or not exists(select 1 from storage_locations where id=loc and active) then raise exception 'Izaberite lokaciju'; end if;
    mid := nullif(it->>'manufacturer_id','')::uuid;
    cid := nullif(it->>'category_id','')::uuid;
    insert into products(sku,name,manufacturer_id,category_id,unit,dimensions,image_url)
      values(trim(it->>'sku'),trim(it->>'name'),mid,cid,trim(it->>'unit'),nullif(trim(it->>'dimensions'),''),nullif(it->>'image_url',''))
      on conflict(sku) do update set updated_at=now(), active=true,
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

-- p_data: {name, sku, unit, manufacturer_id, category_id, dimensions, min_stock, image_url}
create or replace function update_product(p_id uuid, p_data jsonb) returns void
language plpgsql security definer set search_path=public as $$
begin
  perform require_staff();
  if coalesce(trim(p_data->>'name'),'')='' or coalesce(trim(p_data->>'sku'),'')='' or coalesce(trim(p_data->>'unit'),'')=''
    then raise exception 'Obavezna polja: naziv, šifra, JM'; end if;
  if coalesce(nullif(p_data->>'min_stock','')::numeric,0)<0 then raise exception 'Minimum ne može biti negativan'; end if;
  update products set
    sku=trim(p_data->>'sku'), name=trim(p_data->>'name'), unit=trim(p_data->>'unit'),
    manufacturer_id=nullif(p_data->>'manufacturer_id','')::uuid, category_id=nullif(p_data->>'category_id','')::uuid,
    dimensions=nullif(trim(p_data->>'dimensions'),''), image_url=nullif(p_data->>'image_url',''),
    min_stock=coalesce(nullif(p_data->>'min_stock','')::numeric,0), updated_at=now()
  where id=p_id;
  if not found then raise exception 'Proizvod ne postoji'; end if;
  insert into audit_logs(action,entity,entity_id,details) values('update','product',p_id,p_data);
end $$;

-- Refuses while stock exists. No history -> really deleted. Has history -> archived (hidden, history kept).
create or replace function delete_product(p_id uuid) returns text
language plpgsql security definer set search_path=public as $$
declare total numeric; u text;
begin
  perform require_staff();
  select unit into u from products where id=p_id;
  if not found then raise exception 'Proizvod ne postoji'; end if;
  select coalesce(sum(quantity),0) into total from stock_balances where product_id=p_id;
  if total>0 then raise exception 'Proizvod ima zalihu (% %). Prvo je izdaj preko „Izdavanje robe“.', trim_scale(total), u; end if;
  begin
    delete from stock_balances where product_id=p_id;
    delete from products where id=p_id;
    insert into audit_logs(action,entity,entity_id) values('delete','product',p_id);
    return 'deleted';
  exception when foreign_key_violation then
    update products set active=false, updated_at=now() where id=p_id;
    insert into audit_logs(action,entity,entity_id) values('archive','product',p_id);
    return 'archived';
  end;
end $$;

-- Defense in depth: signed-out callers cannot even call the business functions
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname in ('receive_goods','issue_goods','confirm_goods_receipt','approve_requisition','issue_requisition',
      'transfer_stock','confirm_outgoing','set_delivery_status','start_stock_count','apply_stock_count','reverse_movement','next_doc_number',
      'update_product','delete_product')
  loop
    execute format('revoke execute on function %s from public, anon', f.sig);
    execute format('grant execute on function %s to authenticated', f.sig);
  end loop;
end $$;
