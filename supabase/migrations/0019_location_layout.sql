-- 0019: warehouse map. A location's place on its warehouse's 2D grid is stored in storage_locations.layout as {x, y, w, h}
-- (whole grid cells, top-left origin). Staff place, move and resize locations; null removes a location from the map. Re-runnable.
create or replace function set_location_layout(p_id uuid, p_x int, p_y int, p_w int default 1, p_h int default 1) returns void
language plpgsql security definer set search_path=public as $$
declare l storage_locations; o record;
begin
  perform require_staff();
  select * into l from storage_locations where id=p_id for update;
  if not found then raise exception 'Lokacija ne postoji'; end if;
  if p_x is null or p_y is null then
    update storage_locations set layout=null where id=p_id;
  else
    if p_x<0 or p_y<0 or p_w<1 or p_h<1 or p_w>20 or p_h>20 or p_x+p_w>60 or p_y+p_h>40 then
      raise exception 'Lokacija mora biti unutar mreže 60 × 40 polja (širina i visina od 1 do 20)'; end if;
    -- no two active locations of the same warehouse may overlap
    for o in select code, layout from storage_locations where warehouse_id=l.warehouse_id and id<>p_id and active and layout is not null loop
      if p_x < (o.layout->>'x')::int + (o.layout->>'w')::int and (o.layout->>'x')::int < p_x+p_w
         and p_y < (o.layout->>'y')::int + (o.layout->>'h')::int and (o.layout->>'y')::int < p_y+p_h then
        raise exception 'Mesto je zauzeto lokacijom %', o.code; end if;
    end loop;
    update storage_locations set layout=jsonb_build_object('x',p_x,'y',p_y,'w',p_w,'h',p_h) where id=p_id;
  end if;
  insert into audit_logs(action,entity,entity_id,details) values('layout','storage_location',p_id,
    case when p_x is null then null else jsonb_build_object('x',p_x,'y',p_y,'w',p_w,'h',p_h) end);
end $$;

revoke execute on function set_location_layout(uuid, int, int, int, int) from public, anon;
grant execute on function set_location_layout(uuid, int, int, int, int) to authenticated;
