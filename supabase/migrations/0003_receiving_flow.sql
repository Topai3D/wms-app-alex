-- 0003: manufacturer/dimensions, one-step receive/issue RPCs, product images. Re-runnable.
alter table products add column if not exists manufacturer text, add column if not exists dimensions text;
drop policy if exists staff_read_profiles on profiles;
create policy staff_read_profiles on profiles for select to authenticated using (auth_role() in ('administrator','magacioner'));

create or replace function default_location(p_wh uuid) returns uuid language plpgsql security definer set search_path=public as $$
declare lid uuid; wc text;
begin
  select code into wc from warehouses where id=p_wh;
  insert into storage_locations(warehouse_id,code,loc_type,notes) values(p_wh, wc||'-PRIJEM','receiving','Podrazumevana lokacija')
    on conflict (warehouse_id, code) do nothing;
  select id into lid from storage_locations where warehouse_id=p_wh and code=wc||'-PRIJEM';
  return lid;
end $$;
revoke execute on function default_location from public, anon, authenticated;

-- p_items: [{sku,name,manufacturer,unit,dimensions,image_url,qty}] — creates unknown products, adds stock to known ones
create or replace function receive_goods(p_wh uuid, p_supplier text, p_items jsonb) returns uuid
language plpgsql security definer set search_path=public as $$
declare rid uuid; it jsonb; pid uuid; loc uuid; q numeric;
begin
  perform require_staff();
  if jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)=0 then raise exception 'Nema stavki'; end if;
  loc := default_location(p_wh);
  insert into goods_receipts(warehouse_id,supplier,status,confirmed_at) values(p_wh,coalesce(trim(p_supplier),''),'confirmed',now()) returning id into rid;
  for it in select * from jsonb_array_elements(p_items) loop
    q := (it->>'qty')::numeric;
    if q is null or q<=0 then raise exception 'Količina mora biti veća od 0'; end if;
    if coalesce(trim(it->>'name'),'')='' or coalesce(trim(it->>'sku'),'')='' or coalesce(trim(it->>'manufacturer'),'')='' or coalesce(trim(it->>'unit'),'')=''
      then raise exception 'Obavezna polja: naziv, šifra, proizvođač, JM'; end if;
    insert into products(sku,name,manufacturer,unit,dimensions,image_url)
      values(trim(it->>'sku'),trim(it->>'name'),trim(it->>'manufacturer'),trim(it->>'unit'),nullif(trim(it->>'dimensions'),''),nullif(it->>'image_url',''))
      on conflict(sku) do update set updated_at=now(), manufacturer=coalesce(products.manufacturer,excluded.manufacturer),
        dimensions=coalesce(products.dimensions,excluded.dimensions), image_url=coalesce(products.image_url,excluded.image_url)
      returning id into pid;
    insert into goods_receipt_items(receipt_id,product_id,location_id,quantity) values(rid,pid,loc,q);
    perform apply_movement(pid,null,loc,q,'receipt','goods_receipt',rid);
  end loop;
  insert into audit_logs(action,entity,entity_id) values('receive','goods_receipt',rid);
  return rid;
end $$;

-- p_items: [{product_id, qty}] — takes stock from locations with the most stock first; all-or-nothing
create or replace function issue_goods(p_wh uuid, p_recipient text, p_reason text, p_items jsonb) returns uuid
language plpgsql security definer set search_path=public as $$
declare oid uuid; it jsonb; pid uuid; need numeric; b record; take numeric;
begin
  perform require_staff();
  if jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)=0 then raise exception 'Nema stavki'; end if;
  insert into outgoing_transactions(warehouse_id,recipient,reason,status,confirmed_at) values(p_wh,nullif(trim(p_recipient),''),nullif(trim(p_reason),''),'confirmed',now()) returning id into oid;
  for it in select * from jsonb_array_elements(p_items) loop
    pid := (it->>'product_id')::uuid; need := (it->>'qty')::numeric;
    if need is null or need<=0 then raise exception 'Količina mora biti veća od 0'; end if;
    for b in select sb.location_id, sb.quantity from stock_balances sb join storage_locations l on l.id=sb.location_id
             where sb.product_id=pid and l.warehouse_id=p_wh and sb.quantity>0 order by sb.quantity desc for update of sb loop
      exit when need<=0;
      take := least(b.quantity, need);
      insert into outgoing_transaction_items(outgoing_id,product_id,location_id,quantity) values(oid,pid,b.location_id,take);
      perform apply_movement(pid,b.location_id,null,take,'issue','outgoing',oid);
      need := need-take;
    end loop;
    if need>0 then raise exception 'Nedovoljno zaliha za proizvod %', (select sku from products where id=pid); end if;
  end loop;
  insert into audit_logs(action,entity,entity_id) values('issue','outgoing',oid);
  return oid;
end $$;

insert into storage.buckets(id,name,public) values('product-images','product-images',true) on conflict do nothing;
drop policy if exists "staff upload product images" on storage.objects;
create policy "staff upload product images" on storage.objects for insert to authenticated
  with check (bucket_id='product-images' and auth_role() in ('administrator','magacioner'));
