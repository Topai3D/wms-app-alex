-- 0020: racks with shelves and pallet slots. A rack is a storage_location with loc_type 'rack' (it is what sits on the
-- warehouse map); its pallet slots are child locations (parent_id = rack, loc_type 'pallet') numbered by shelf (1 = bottom)
-- and slot (1 = left), coded RACK-SS-PP. Stock lives on slots, never on the rack itself. Re-runnable.
alter table storage_locations add column if not exists shelf_no int check (shelf_no >= 1);
alter table storage_locations add column if not exists slot_no int check (slot_no >= 1);

-- Creates a rack or changes its size. Slots that fall outside the new size are deactivated (only if empty);
-- slots that come back into range are reactivated. Returns the rack id.
create or replace function set_rack(p_warehouse uuid, p_code text, p_shelves int, p_slots int) returns uuid
language plpgsql security definer set search_path=public as $$
declare r storage_locations; c text := upper(trim(coalesce(p_code,''))); s int; p int; sc text; o storage_locations; busy text;
begin
  perform require_staff();
  if c = '' then raise exception 'Unesi oznaku regala'; end if;
  if p_shelves is null or p_slots is null or p_shelves < 1 or p_slots < 1 or p_shelves > 20 or p_slots > 50 then
    raise exception 'Regal mora imati od 1 do 20 polica i od 1 do 50 paletnih mesta po polici'; end if;
  if not exists(select 1 from warehouses where id=p_warehouse and active) then raise exception 'Magacin ne postoji'; end if;

  select * into r from storage_locations where warehouse_id=p_warehouse and code=c for update;
  if found and r.loc_type <> 'rack' then raise exception 'Oznaka % je već zauzeta lokacijom koja nije regal', c; end if;
  if not found then
    insert into storage_locations(warehouse_id, code, loc_type) values(p_warehouse, c, 'rack') returning * into r;
  elsif not r.active then
    update storage_locations set active=true where id=r.id;
  end if;

  -- slots outside the new size must be empty before they are deactivated
  select string_agg(l.code, ', ' order by l.code) into busy from storage_locations l
    where l.parent_id=r.id and l.active and (l.shelf_no > p_shelves or l.slot_no > p_slots)
      and exists(select 1 from stock_balances b where b.location_id=l.id and b.quantity > 0);
  if busy is not null then raise exception 'Prvo isprazni paletna mesta: %', busy; end if;
  update storage_locations set active=false where parent_id=r.id and active and (shelf_no > p_shelves or slot_no > p_slots);

  for s in 1..p_shelves loop
    for p in 1..p_slots loop
      sc := c || '-' || lpad(s::text, 2, '0') || '-' || lpad(p::text, 2, '0');
      select * into o from storage_locations where warehouse_id=p_warehouse and code=sc;
      if not found then
        insert into storage_locations(warehouse_id, parent_id, code, loc_type, shelf_no, slot_no) values(p_warehouse, r.id, sc, 'pallet', s, p);
      elsif o.parent_id is distinct from r.id then
        raise exception 'Oznaka % je već zauzeta drugom lokacijom', sc;
      else
        update storage_locations set active=true, shelf_no=s, slot_no=p where id=o.id;
      end if;
    end loop;
  end loop;

  insert into audit_logs(action,entity,entity_id,details) values('rack','storage_location',r.id,
    jsonb_build_object('code',c,'shelves',p_shelves,'slots',p_slots));
  return r.id;
end $$;

-- Removes an empty rack: the rack and all its slots are deactivated and it leaves the map.
create or replace function remove_rack(p_id uuid) returns void
language plpgsql security definer set search_path=public as $$
declare r storage_locations;
begin
  perform require_staff();
  select * into r from storage_locations where id=p_id for update;
  if not found or r.loc_type <> 'rack' then raise exception 'Regal ne postoji'; end if;
  if exists(select 1 from stock_balances b join storage_locations l on l.id=b.location_id where l.parent_id=p_id and b.quantity > 0) then
    raise exception 'Regal nije prazan'; end if;
  update storage_locations set active=false where parent_id=p_id;
  update storage_locations set active=false, layout=null where id=p_id;
  insert into audit_logs(action,entity,entity_id,details) values('rack_removed','storage_location',p_id, jsonb_build_object('code',r.code));
end $$;

revoke execute on function set_rack(uuid, text, int, int) from public, anon;
grant execute on function set_rack(uuid, text, int, int) to authenticated;
revoke execute on function remove_rack(uuid) from public, anon;
grant execute on function remove_rack(uuid) to authenticated;

-- Guards: goods go onto a rack's slots, never onto the rack itself, and a location holding stock cannot become a rack.
create or replace function forbid_stock_on_rack() returns trigger language plpgsql as $$
begin
  if new.to_location is not null and exists(select 1 from storage_locations where id=new.to_location and loc_type='rack') then
    raise exception 'Roba se ne stavlja na regal, nego na paletno mesto u regalu'; end if;
  return new;
end $$;
drop trigger if exists no_stock_on_rack on stock_movements;
create trigger no_stock_on_rack before insert on stock_movements for each row execute function forbid_stock_on_rack();

create or replace function forbid_rack_with_stock() returns trigger language plpgsql as $$
begin
  if new.loc_type='rack' and exists(select 1 from stock_balances where location_id=new.id and quantity > 0) then
    raise exception 'Lokacija na kojoj ima robe ne može postati regal'; end if;
  return new;
end $$;
drop trigger if exists rack_without_stock on storage_locations;
create trigger rack_without_stock before update of loc_type on storage_locations for each row execute function forbid_rack_with_stock();
