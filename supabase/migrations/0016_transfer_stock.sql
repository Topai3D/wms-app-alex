-- 0016: stock transfer between locations (also across warehouses) for the transfer screen. Re-runnable.
-- Replaces transfer_stock from 0001: adds an optional reason, Serbian messages, checks that product and destination
-- are active, and an audit entry. Stock still changes only through apply_movement (one 'transfer' movement).
drop function if exists transfer_stock(uuid, uuid, uuid, numeric);

create or replace function transfer_stock(p_product uuid, p_from uuid, p_to uuid, p_qty numeric, p_reason text default null)
returns uuid language plpgsql security definer set search_path=public as $$
declare have numeric; mid uuid;
begin
  perform require_staff();
  if p_qty is null or p_qty <= 0 then raise exception 'Količina mora biti veća od nule'; end if;
  if p_from is null or p_to is null then raise exception 'Izaberi izvornu i odredišnu lokaciju'; end if;
  if p_from = p_to then raise exception 'Izvorna i odredišna lokacija su iste'; end if;
  if not exists(select 1 from products where id=p_product and active) then raise exception 'Proizvod ne postoji ili je arhiviran'; end if;
  if not exists(select 1 from storage_locations where id=p_from) then raise exception 'Izvorna lokacija ne postoji'; end if;
  if not exists(select 1 from storage_locations where id=p_to and active) then raise exception 'Odredišna lokacija ne postoji ili nije aktivna'; end if;
  select quantity into have from stock_balances where product_id=p_product and location_id=p_from for update;
  if coalesce(have, 0) < p_qty then raise exception 'Nema dovoljno robe na izvornoj lokaciji (dostupno: %)', coalesce(have, 0); end if;
  mid := apply_movement(p_product, p_from, p_to, p_qty, 'transfer', 'transfer', null, nullif(trim(p_reason), ''));
  insert into audit_logs(action, entity, entity_id, details)
    values('transfer', 'stock_movement', mid, jsonb_build_object('product_id', p_product, 'from', p_from, 'to', p_to, 'qty', p_qty));
  return mid;
end $$;

revoke execute on function transfer_stock(uuid, uuid, uuid, numeric, text) from public, anon;
grant execute on function transfer_stock(uuid, uuid, uuid, numeric, text) to authenticated;
