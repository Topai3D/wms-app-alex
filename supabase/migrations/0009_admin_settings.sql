-- 0009: user management, company settings, audit view. Re-runnable.

-- Profiles keep the e-mail so the admin screen can show it (auth.users is not readable from the browser)
alter table profiles add column if not exists email text;
update profiles p set email = u.email from auth.users u where u.id = p.id and p.email is distinct from u.email;
create or replace function handle_new_user() returns trigger language plpgsql security definer set search_path=public as $$
begin
  insert into profiles(id, full_name, email) values(new.id, coalesce(nullif(new.raw_user_meta_data->>'full_name',''), new.email), new.email)
  on conflict (id) do update set email = excluded.email;
  return new;
end $$;

-- Profile changes only through the functions below (no direct writes, so an admin cannot lock themselves out by accident)
drop policy if exists admin_write on profiles;

create or replace function set_user_role(p_id uuid, p_role app_role) returns void
language plpgsql security definer set search_path=public as $$
declare cur profiles;
begin
  perform require_admin();
  if p_id = auth.uid() then raise exception 'Ne možeš da menjaš sopstvenu ulogu'; end if;
  select * into cur from profiles where id=p_id for update;
  if not found then raise exception 'Korisnik ne postoji'; end if;
  if cur.role='administrator' and cur.active and p_role<>'administrator'
     and (select count(*) from profiles where role='administrator' and active) <= 1 then raise exception 'Mora ostati bar jedan administrator'; end if;
  update profiles set role=p_role where id=p_id;
  insert into audit_logs(action,entity,entity_id,details) values('set_role','user',p_id,jsonb_build_object('from',cur.role,'to',p_role));
end $$;

create or replace function set_user_active(p_id uuid, p_active boolean) returns void
language plpgsql security definer set search_path=public as $$
declare cur profiles;
begin
  perform require_admin();
  if p_id = auth.uid() then raise exception 'Ne možeš da deaktiviraš sopstveni nalog'; end if;
  select * into cur from profiles where id=p_id for update;
  if not found then raise exception 'Korisnik ne postoji'; end if;
  if cur.role='administrator' and cur.active and not p_active
     and (select count(*) from profiles where role='administrator' and active) <= 1 then raise exception 'Mora ostati bar jedan administrator'; end if;
  update profiles set active=p_active where id=p_id;
  insert into audit_logs(action,entity,entity_id,details) values('set_active','user',p_id,jsonb_build_object('active',p_active));
end $$;

create or replace function set_user_name(p_id uuid, p_name text) returns void
language plpgsql security definer set search_path=public as $$
begin
  perform require_admin();
  if coalesce(trim(p_name),'')='' then raise exception 'Ime je obavezno'; end if;
  update profiles set full_name=trim(p_name) where id=p_id;
  if not found then raise exception 'Korisnik ne postoji'; end if;
  insert into audit_logs(action,entity,entity_id,details) values('set_name','user',p_id,jsonb_build_object('name',trim(p_name)));
end $$;

-- Company details printed on delivery notes (single row)
create table if not exists company_settings(
  id boolean primary key default true check (id),
  name text not null default 'Naziv firme', address text not null default '', tax_id text not null default '', phone text not null default '',
  updated_at timestamptz not null default now());
insert into company_settings(id) values(true) on conflict do nothing;
alter table company_settings enable row level security;
drop policy if exists read_all on company_settings;
create policy read_all on company_settings for select to authenticated using (true);

create or replace function save_company(p_name text, p_address text, p_tax_id text, p_phone text) returns void
language plpgsql security definer set search_path=public as $$
begin
  perform require_admin();
  if coalesce(trim(p_name),'')='' then raise exception 'Naziv firme je obavezan'; end if;
  update company_settings set name=trim(p_name), address=trim(coalesce(p_address,'')), tax_id=trim(coalesce(p_tax_id,'')), phone=trim(coalesce(p_phone,'')), updated_at=now() where id;
  insert into audit_logs(action,entity,details) values('update','company_settings',jsonb_build_object('name',trim(p_name)));
end $$;

-- Audit trail with user names (administrator only, through audit_logs' own policy)
create index if not exists audit_logs_created_idx on audit_logs(created_at desc);
drop view if exists audit_history;
create view audit_history with (security_invoker = true) as
select a.id, a.created_at, a.action, a.entity, a.entity_id, a.details, a.user_id, p.full_name as user_name
from audit_logs a left join profiles p on p.id = a.user_id;
revoke all on audit_history from anon, public;
grant select on audit_history to authenticated;

do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname in ('set_user_role','set_user_active','set_user_name','save_company')
  loop
    execute format('revoke execute on function %s from public, anon', f.sig);
    execute format('grant execute on function %s to authenticated', f.sig);
  end loop;
end $$;
