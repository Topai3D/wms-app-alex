-- WMS core: schema, RLS, atomic stock functions
create extension if not exists pgcrypto;
create type app_role as enum ('administrator','magacioner','majstor','vozac');
create type doc_status as enum ('draft','confirmed','cancelled');
create type req_status as enum ('draft','submitted','pending_approval','approved','partially_issued','issued','rejected','cancelled');
create type movement_type as enum ('receipt','issue','transfer','adjustment','return','reversal');

create table profiles(
  id uuid primary key references auth.users on delete cascade,
  full_name text not null, role app_role not null default 'majstor',
  active boolean not null default true, created_at timestamptz default now());

create or replace function auth_role() returns app_role
language sql stable security definer set search_path=public as
$$ select role from profiles where id=auth.uid() and active $$;

create table warehouses(id uuid primary key default gen_random_uuid(), code text unique not null, name text not null, active boolean default true);
create table storage_locations(
  id uuid primary key default gen_random_uuid(),
  warehouse_id uuid not null references warehouses, parent_id uuid references storage_locations,
  code text not null, loc_type text not null, capacity numeric(14,3) check (capacity>=0),
  layout jsonb, active boolean default true, notes text,
  unique(warehouse_id, code));
create table product_categories(id uuid primary key default gen_random_uuid(), name text unique not null);
create table products(
  id uuid primary key default gen_random_uuid(),
  sku text unique not null, name text not null, description text,
  category_id uuid references product_categories, unit text not null,
  barcode text unique, image_url text,
  min_stock numeric(14,3) not null default 0 check (min_stock>=0),
  active boolean default true, created_at timestamptz default now(), updated_at timestamptz default now());

-- Projection of the ledger; only written by apply_movement()
create table stock_balances(
  product_id uuid references products, location_id uuid references storage_locations,
  quantity numeric(14,3) not null check (quantity>=0),
  primary key(product_id, location_id));

-- Append-only ledger
create table stock_movements(
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references products,
  from_location uuid references storage_locations, to_location uuid references storage_locations,
  quantity numeric(14,3) not null check (quantity>0),
  type movement_type not null, doc_type text, doc_id uuid, reverses uuid references stock_movements,
  reason text, user_id uuid not null default auth.uid() references profiles,
  created_at timestamptz not null default now(),
  check (from_location is not null or to_location is not null));
create function forbid_change() returns trigger language plpgsql as
$$ begin raise exception 'stock_movements is append-only'; end $$;
create trigger ledger_immutable before update or delete on stock_movements
  for each row execute function forbid_change();

-- Safe document numbers (row lock via upsert; no duplicates under concurrency)
create table doc_counters(prefix text, year int, last int not null default 0, primary key(prefix,year));
create function next_doc_number(p text) returns text language plpgsql security definer set search_path=public as $$
declare n int; y int := extract(year from now());
begin
  insert into doc_counters values(p,y,1) on conflict(prefix,year) do update set last=doc_counters.last+1 returning last into n;
  return p||'-'||y||'-'||lpad(n::text,5,'0');
end $$;

create table goods_receipts(
  id uuid primary key default gen_random_uuid(), number text unique not null default next_doc_number('PR'),
  warehouse_id uuid not null references warehouses, supplier text not null, supplier_doc text,
  status doc_status not null default 'draft', notes text,
  created_by uuid not null default auth.uid() references profiles, created_at timestamptz default now(), confirmed_at timestamptz);
create table goods_receipt_items(
  id uuid primary key default gen_random_uuid(), receipt_id uuid not null references goods_receipts on delete cascade,
  product_id uuid not null references products, location_id uuid not null references storage_locations,
  quantity numeric(14,3) not null check (quantity>0), unit_cost numeric(14,2));

create table requisitions(
  id uuid primary key default gen_random_uuid(), number text unique not null default next_doc_number('TR'),
  requester_id uuid not null default auth.uid() references profiles, department text, priority text default 'normal',
  required_date date, status req_status not null default 'draft', reason text,
  approved_by uuid references profiles, created_at timestamptz default now());
create table requisition_items(
  id uuid primary key default gen_random_uuid(), requisition_id uuid not null references requisitions on delete cascade,
  product_id uuid not null references products, requested numeric(14,3) not null check (requested>0),
  approved numeric(14,3) not null default 0 check (approved>=0),
  issued numeric(14,3) not null default 0 check (issued>=0 and issued<=approved), notes text);

create table audit_logs(id bigint generated always as identity primary key, user_id uuid default auth.uid(),
  action text not null, entity text, entity_id uuid, details jsonb, created_at timestamptz default now());

-- Core primitive: the ONLY way stock changes. Not callable by clients.
create function apply_movement(p_product uuid, p_from uuid, p_to uuid, p_qty numeric,
  p_type movement_type, p_doc_type text, p_doc_id uuid, p_reason text default null)
returns uuid language plpgsql security definer set search_path=public as $$
declare mid uuid;
begin
  if p_qty<=0 then raise exception 'Quantity must be positive'; end if;
  if p_from is not null then
    update stock_balances set quantity=quantity-p_qty
      where product_id=p_product and location_id=p_from and quantity>=p_qty;
    if not found then raise exception 'Insufficient stock at source location'; end if;
  end if;
  if p_to is not null then
    insert into stock_balances values(p_product,p_to,p_qty)
      on conflict(product_id,location_id) do update set quantity=stock_balances.quantity+p_qty;
  end if;
  insert into stock_movements(product_id,from_location,to_location,quantity,type,doc_type,doc_id,reason)
    values(p_product,p_from,p_to,p_qty,p_type,p_doc_type,p_doc_id,p_reason) returning id into mid;
  return mid;
end $$;
revoke execute on function apply_movement from public, anon, authenticated;

create function require_staff() returns void language plpgsql stable security definer set search_path=public as $$
begin if auth_role() not in ('administrator','magacioner') then raise exception 'Not authorized'; end if; end $$;

create function confirm_goods_receipt(p_id uuid) returns void language plpgsql security definer set search_path=public as $$
declare r goods_receipts; i goods_receipt_items;
begin
  perform require_staff();
  select * into r from goods_receipts where id=p_id for update;
  if r.status<>'draft' then raise exception 'Receipt already %', r.status; end if;  -- blocks double posting
  for i in select * from goods_receipt_items where receipt_id=p_id loop
    perform apply_movement(i.product_id,null,i.location_id,i.quantity,'receipt','goods_receipt',p_id);
  end loop;
  update goods_receipts set status='confirmed', confirmed_at=now() where id=p_id;
  insert into audit_logs(action,entity,entity_id) values('confirm','goods_receipt',p_id);
end $$;

create function approve_requisition(p_id uuid, p_lines jsonb) returns void language plpgsql security definer set search_path=public as $$
declare r requisitions; l jsonb;
begin
  perform require_staff();
  select * into r from requisitions where id=p_id for update;
  if r.status not in ('submitted','pending_approval') then raise exception 'Invalid status'; end if;
  if r.requester_id=auth.uid() and auth_role()<>'administrator' then raise exception 'Cannot approve own requisition'; end if;
  for l in select * from jsonb_array_elements(p_lines) loop
    update requisition_items set approved=least((l->>'approved')::numeric, requested)
      where id=(l->>'item_id')::uuid and requisition_id=p_id;
  end loop;
  update requisitions set status='approved', approved_by=auth.uid() where id=p_id;
  insert into audit_logs(action,entity,entity_id,details) values('approve','requisition',p_id,p_lines);
end $$;

-- p_lines: [{"item_id":..., "location_id":..., "qty":...}] — supports partial, repeated issuance
create function issue_requisition(p_id uuid, p_lines jsonb) returns void language plpgsql security definer set search_path=public as $$
declare r requisitions; l jsonb; it requisition_items; q numeric;
begin
  perform require_staff();
  select * into r from requisitions where id=p_id for update;
  if r.status not in ('approved','partially_issued') then raise exception 'Requisition not issuable'; end if;
  for l in select * from jsonb_array_elements(p_lines) loop
    q := (l->>'qty')::numeric;
    select * into it from requisition_items where id=(l->>'item_id')::uuid and requisition_id=p_id for update;
    if it.issued+q>it.approved then raise exception 'Exceeds approved quantity'; end if;
    perform apply_movement(it.product_id,(l->>'location_id')::uuid,null,q,'issue','requisition',p_id);
    update requisition_items set issued=issued+q where id=it.id;
  end loop;
  update requisitions set status = case when exists(select 1 from requisition_items where requisition_id=p_id and issued<approved)
    then 'partially_issued' else 'issued' end::req_status where id=p_id;
  insert into audit_logs(action,entity,entity_id,details) values('issue','requisition',p_id,p_lines);
end $$;

create function transfer_stock(p_product uuid, p_from uuid, p_to uuid, p_qty numeric) returns void
language plpgsql security definer set search_path=public as $$
begin
  perform require_staff();
  if p_from=p_to then raise exception 'Source and destination are the same'; end if;
  perform apply_movement(p_product,p_from,p_to,p_qty,'transfer','transfer',null);
end $$;

-- RLS: stock tables are read-only to clients; all writes go through the functions above
do $$ declare t text; begin
  foreach t in array array['profiles','warehouses','storage_locations','product_categories','products','stock_balances',
   'stock_movements','goods_receipts','goods_receipt_items','requisitions','requisition_items','audit_logs','doc_counters']
  loop execute format('alter table %I enable row level security', t); end loop; end $$;

create policy read_all on warehouses for select to authenticated using (true);
create policy read_all on storage_locations for select to authenticated using (true);
create policy read_all on product_categories for select to authenticated using (true);
create policy read_all on products for select to authenticated using (true);
create policy read_all on stock_balances for select to authenticated using (auth_role() in ('administrator','magacioner','majstor'));
create policy staff_read on stock_movements for select to authenticated using (auth_role() in ('administrator','magacioner'));
create policy self_or_admin on profiles for select to authenticated using (id=auth.uid() or auth_role()='administrator');
create policy admin_write on profiles for all to authenticated using (auth_role()='administrator') with check (auth_role()='administrator');
create policy admin_write on products for all to authenticated using (auth_role()='administrator') with check (auth_role()='administrator');
create policy staff_write on storage_locations for all to authenticated using (auth_role() in ('administrator','magacioner')) with check (auth_role() in ('administrator','magacioner'));
create policy staff_all on goods_receipts for all to authenticated using (auth_role() in ('administrator','magacioner'))
  with check (auth_role() in ('administrator','magacioner') and status='draft');  -- confirmation only via RPC
create policy staff_all on goods_receipt_items for all to authenticated using (auth_role() in ('administrator','magacioner'))
  with check (exists(select 1 from goods_receipts g where g.id=receipt_id and g.status='draft'));
create policy req_read on requisitions for select to authenticated using (requester_id=auth.uid() or auth_role() in ('administrator','magacioner'));
create policy req_create on requisitions for insert to authenticated with check (requester_id=auth.uid() and status in ('draft','submitted'));
create policy req_items_read on requisition_items for select to authenticated using (exists(select 1 from requisitions r where r.id=requisition_id and (r.requester_id=auth.uid() or auth_role() in ('administrator','magacioner'))));
create policy req_items_insert on requisition_items for insert to authenticated with check (approved=0 and issued=0 and exists(select 1 from requisitions r where r.id=requisition_id and r.requester_id=auth.uid() and r.status in ('draft','submitted')));
create policy admin_read on audit_logs for select to authenticated using (auth_role()='administrator');
