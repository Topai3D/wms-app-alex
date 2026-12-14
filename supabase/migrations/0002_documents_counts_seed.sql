-- 0002: delivery notes, outgoing, stock counts, reversals, auto-profile, demo seed. Re-runnable.
do $$ begin
  create type dn_status as enum ('draft','ready','collected','in_transit','delivered','cancelled');
exception when duplicate_object then null; end $$;
do $$ begin
  create type count_status as enum ('open','applied','cancelled');
exception when duplicate_object then null; end $$;

-- Auto-create profile for every new auth user (default role: majstor)
create or replace function handle_new_user() returns trigger language plpgsql security definer set search_path=public as $$
begin
  insert into profiles(id, full_name) values(new.id, coalesce(new.raw_user_meta_data->>'full_name', new.email))
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function handle_new_user();

-- apply_movement gets a "reverses" link (a unique index blocks reversing the same movement twice)
drop function if exists apply_movement(uuid,uuid,uuid,numeric,movement_type,text,uuid,text);
create or replace function apply_movement(p_product uuid, p_from uuid, p_to uuid, p_qty numeric,
  p_type movement_type, p_doc_type text, p_doc_id uuid, p_reason text default null, p_reverses uuid default null)
returns uuid language plpgsql security definer set search_path=public as $$
declare mid uuid;
begin
  if p_qty<=0 then raise exception 'Quantity must be positive'; end if;
  if p_from is not null then
    update stock_balances set quantity=quantity-p_qty where product_id=p_product and location_id=p_from and quantity>=p_qty;
    if not found then raise exception 'Insufficient stock at source location'; end if;
  end if;
  if p_to is not null then
    insert into stock_balances values(p_product,p_to,p_qty)
      on conflict(product_id,location_id) do update set quantity=stock_balances.quantity+p_qty;
  end if;
  insert into stock_movements(product_id,from_location,to_location,quantity,type,doc_type,doc_id,reason,reverses)
    values(p_product,p_from,p_to,p_qty,p_type,p_doc_type,p_doc_id,p_reason,p_reverses) returning id into mid;
  return mid;
end $$;
revoke execute on function apply_movement from public, anon, authenticated;
create unique index if not exists one_reversal_per_movement on stock_movements(reverses) where reverses is not null;

-- Outgoing goods
create table if not exists outgoing_transactions(
  id uuid primary key default gen_random_uuid(), number text unique not null default next_doc_number('IR'),
  warehouse_id uuid not null references warehouses, requisition_id uuid references requisitions,
  recipient text, reason text, status doc_status not null default 'draft',
  created_by uuid not null default auth.uid() references profiles, created_at timestamptz default now(), confirmed_at timestamptz);
create table if not exists outgoing_transaction_items(
  id uuid primary key default gen_random_uuid(), outgoing_id uuid not null references outgoing_transactions on delete cascade,
  product_id uuid not null references products, location_id uuid not null references storage_locations,
  quantity numeric(14,3) not null check (quantity>0));

-- Delivery notes (never touch stock themselves, so no double decrease)
create table if not exists delivery_notes(
  id uuid primary key default gen_random_uuid(), number text unique not null default next_doc_number('OT'),
  recipient text not null, driver_id uuid references profiles, vehicle_reg text,
  requisition_id uuid references requisitions, outgoing_id uuid references outgoing_transactions,
  status dn_status not null default 'draft', notes text,
  created_by uuid not null default auth.uid() references profiles, created_at timestamptz default now(),
  collected_at timestamptz, collected_by uuid references profiles);
create table if not exists delivery_note_items(
  id uuid primary key default gen_random_uuid(), delivery_note_id uuid not null references delivery_notes on delete cascade,
  product_id uuid not null references products, quantity numeric(14,3) not null check (quantity>0));

-- Stock counts
create table if not exists stock_counts(
  id uuid primary key default gen_random_uuid(), number text unique not null default next_doc_number('PO'),
  warehouse_id uuid not null references warehouses, status count_status not null default 'open',
  created_by uuid not null default auth.uid() references profiles, created_at timestamptz default now(), applied_at timestamptz);
create table if not exists stock_count_items(
  id uuid primary key default gen_random_uuid(), count_id uuid not null references stock_counts on delete cascade,
  product_id uuid not null references products, location_id uuid not null references storage_locations,
  expected numeric(14,3) not null, counted numeric(14,3) check (counted>=0), unique(count_id,product_id,location_id));

create or replace function require_admin() returns void language plpgsql stable security definer set search_path=public as $$
begin if auth_role()<>'administrator' then raise exception 'Administrator only'; end if; end $$;

create or replace function confirm_outgoing(p_id uuid) returns void language plpgsql security definer set search_path=public as $$
declare o outgoing_transactions; i outgoing_transaction_items;
begin
  perform require_staff();
  select * into o from outgoing_transactions where id=p_id for update;
  if o.status<>'draft' then raise exception 'Outgoing transaction already %', o.status; end if;
  for i in select * from outgoing_transaction_items where outgoing_id=p_id loop
    perform apply_movement(i.product_id,i.location_id,null,i.quantity,'issue','outgoing',p_id);
  end loop;
  update outgoing_transactions set status='confirmed', confirmed_at=now() where id=p_id;
  insert into audit_logs(action,entity,entity_id) values('confirm','outgoing',p_id);
end $$;

create or replace function set_delivery_status(p_id uuid, p_status dn_status, p_notes text default null)
returns void language plpgsql security definer set search_path=public as $$
declare d delivery_notes; staff boolean := auth_role() in ('administrator','magacioner');
begin
  select * into d from delivery_notes where id=p_id for update;
  if not found then raise exception 'Delivery note not found'; end if;
  if staff then null;
  elsif auth_role()='vozac' and d.driver_id=auth.uid() and p_status in ('collected','in_transit','delivered') then null;
  else raise exception 'Not authorized'; end if;
  update delivery_notes set status=p_status, notes=coalesce(p_notes,notes),
    collected_at = case when p_status='collected' then now() else collected_at end,
    collected_by = case when p_status='collected' then auth.uid() else collected_by end where id=p_id;
  insert into audit_logs(action,entity,entity_id,details) values('status','delivery_note',p_id,jsonb_build_object('status',p_status));
end $$;

create or replace function start_stock_count(p_warehouse uuid) returns uuid language plpgsql security definer set search_path=public as $$
declare cid uuid;
begin
  perform require_staff();
  insert into stock_counts(warehouse_id) values(p_warehouse) returning id into cid;
  insert into stock_count_items(count_id,product_id,location_id,expected)
    select cid,b.product_id,b.location_id,b.quantity from stock_balances b
    join storage_locations l on l.id=b.location_id where l.warehouse_id=p_warehouse;
  return cid;
end $$;

-- Adjusts to the counted figure relative to CURRENT stock (safe if stock moved during the count)
create or replace function apply_stock_count(p_id uuid) returns void language plpgsql security definer set search_path=public as $$
declare c stock_counts; i stock_count_items; cur numeric; d numeric;
begin
  perform require_admin();
  select * into c from stock_counts where id=p_id for update;
  if c.status<>'open' then raise exception 'Count already %', c.status; end if;
  for i in select * from stock_count_items where count_id=p_id and counted is not null loop
    select coalesce(quantity,0) into cur from stock_balances where product_id=i.product_id and location_id=i.location_id;
    d := i.counted - coalesce(cur,0);
    if d>0 then perform apply_movement(i.product_id,null,i.location_id,d,'adjustment','stock_count',p_id,'Stock count');
    elsif d<0 then perform apply_movement(i.product_id,i.location_id,null,-d,'adjustment','stock_count',p_id,'Stock count'); end if;
  end loop;
  update stock_counts set status='applied', applied_at=now() where id=p_id;
  insert into audit_logs(action,entity,entity_id) values('apply','stock_count',p_id);
end $$;

create or replace function reverse_movement(p_id uuid, p_reason text) returns uuid language plpgsql security definer set search_path=public as $$
declare m stock_movements;
begin
  perform require_admin();
  select * into m from stock_movements where id=p_id;
  if not found then raise exception 'Movement not found'; end if;
  if m.type='reversal' then raise exception 'Cannot reverse a reversal'; end if;
  insert into audit_logs(action,entity,entity_id,details) values('reverse','stock_movement',p_id,jsonb_build_object('reason',p_reason));
  return apply_movement(m.product_id,m.to_location,m.from_location,m.quantity,'reversal',m.doc_type,m.doc_id,p_reason,m.id);
end $$;
revoke execute on function require_staff, require_admin from public, anon;  -- helpers used only inside RPCs

-- RLS
do $$ declare t text; begin
  foreach t in array array['outgoing_transactions','outgoing_transaction_items','delivery_notes','delivery_note_items','stock_counts','stock_count_items']
  loop execute format('alter table %I enable row level security', t); end loop; end $$;
drop policy if exists staff_all on outgoing_transactions; drop policy if exists staff_all on outgoing_transaction_items;
drop policy if exists staff_all on delivery_notes; drop policy if exists driver_read on delivery_notes;
drop policy if exists staff_all on delivery_note_items; drop policy if exists driver_read on delivery_note_items;
drop policy if exists staff_read on stock_counts; drop policy if exists staff_edit on stock_count_items;
create policy staff_all on outgoing_transactions for all to authenticated using (auth_role() in ('administrator','magacioner')) with check (auth_role() in ('administrator','magacioner') and status='draft');
create policy staff_all on outgoing_transaction_items for all to authenticated using (auth_role() in ('administrator','magacioner')) with check (exists(select 1 from outgoing_transactions o where o.id=outgoing_id and o.status='draft'));
create policy staff_all on delivery_notes for all to authenticated using (auth_role() in ('administrator','magacioner')) with check (auth_role() in ('administrator','magacioner'));
create policy driver_read on delivery_notes for select to authenticated using (driver_id=auth.uid());
create policy staff_all on delivery_note_items for all to authenticated using (auth_role() in ('administrator','magacioner')) with check (auth_role() in ('administrator','magacioner'));
create policy driver_read on delivery_note_items for select to authenticated using (exists(select 1 from delivery_notes d where d.id=delivery_note_id and d.driver_id=auth.uid()));
create policy staff_read on stock_counts for select to authenticated using (auth_role() in ('administrator','magacioner'));
create policy staff_edit on stock_count_items for all to authenticated using (auth_role() in ('administrator','magacioner'))
  with check (auth_role() in ('administrator','magacioner') and exists(select 1 from stock_counts c where c.id=count_id and c.status='open'));

-- DEMO SEED (sku prefix DEMO-). Runs once; needs an administrator profile to exist.
do $$ declare adm uuid; w uuid; l1 uuid; l2 uuid; c uuid; p1 uuid; p2 uuid; p3 uuid;
begin
  select id into adm from profiles where role='administrator' limit 1;
  if adm is null or exists(select 1 from products where sku like 'DEMO-%') then return; end if;
  perform set_config('request.jwt.claim.sub', adm::text, true);
  insert into warehouses(code,name) values('MAG1','Glavni magacin (DEMO)') on conflict(code) do nothing;
  select id into w from warehouses where code='MAG1';
  insert into storage_locations(warehouse_id,code,loc_type) values(w,'MAG1-A-01-01-01','bin'),(w,'MAG1-A-01-01-02','bin') on conflict do nothing;
  select id into l1 from storage_locations where warehouse_id=w and code='MAG1-A-01-01-01';
  select id into l2 from storage_locations where warehouse_id=w and code='MAG1-A-01-01-02';
  insert into product_categories(name) values('Rezervni delovi') on conflict(name) do nothing;
  select id into c from product_categories where name='Rezervni delovi';
  insert into products(sku,name,category_id,unit,min_stock) values
    ('DEMO-0001','Filter ulja',c,'kom',10),('DEMO-0002','Kočione pločice',c,'kom',20),('DEMO-0003','Motorno ulje 5W-30',c,'l',50);
  select id into p1 from products where sku='DEMO-0001'; select id into p2 from products where sku='DEMO-0002'; select id into p3 from products where sku='DEMO-0003';
  perform apply_movement(p1,null,l1,40,'receipt','seed',null,'Demo data');
  perform apply_movement(p2,null,l1,8,'receipt','seed',null,'Demo data');   -- below minimum on purpose
  perform apply_movement(p3,null,l2,120.5,'receipt','seed',null,'Demo data');
end $$;
