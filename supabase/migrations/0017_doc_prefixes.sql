-- 0017: document-number prefixes the administrator can change (Settings → Brojevi dokumenata). Re-runnable.
-- Each document type keeps its fixed internal code (PR, IR, TR, OT, PO). The counter stays keyed by that code, so numbering
-- continues without a gap or restart when the prefix changes. Only NEW documents get the new prefix; existing numbers never change.
create table if not exists doc_prefixes(
  code text primary key check (code in ('PR','IR','TR','OT','PO')),
  prefix text not null unique check (prefix ~ '^[A-Z0-9]{1,6}$'),
  updated_at timestamptz not null default now());
insert into doc_prefixes(code, prefix) values ('PR','PR'), ('IR','IR'), ('TR','TR'), ('OT','OT'), ('PO','PO') on conflict do nothing;
alter table doc_prefixes enable row level security;
drop policy if exists read_all on doc_prefixes;
create policy read_all on doc_prefixes for select to authenticated using (true);

create or replace function next_doc_number(p text) returns text language plpgsql security definer set search_path=public as $$
declare n int; y int := extract(year from now()); shown text;
begin
  shown := coalesce((select prefix from doc_prefixes where code=p), p);
  insert into doc_counters values(p,y,1) on conflict(prefix,year) do update set last=doc_counters.last+1 returning last into n;
  return shown||'-'||y||'-'||lpad(n::text,5,'0');
end $$;

create or replace function set_doc_prefix(p_code text, p_prefix text) returns void
language plpgsql security definer set search_path=public as $$
declare v text := upper(trim(coalesce(p_prefix,''))); old text; tbl record; clash boolean;
begin
  perform require_admin();
  select prefix into old from doc_prefixes where code=p_code for update;
  if not found then raise exception 'Nepoznata vrsta dokumenta'; end if;
  if v !~ '^[A-Z0-9]{1,6}$' then raise exception 'Prefiks sme da ima od 1 do 6 slova (A–Z) ili cifara'; end if;
  if v = old then return; end if;
  if exists(select 1 from doc_prefixes where prefix=v and code<>p_code) then raise exception 'Prefiks % već koristi druga vrsta dokumenta', v; end if;
  -- a prefix once used by another document type could produce a duplicate number later, so it is refused
  for tbl in select * from (values ('PR','goods_receipts'), ('IR','outgoing_transactions'), ('TR','requisitions'), ('OT','delivery_notes'), ('PO','stock_counts')) x(code, name) where x.code<>p_code loop
    execute format('select exists(select 1 from %I where number like $1)', tbl.name) into clash using v||'-%';
    if clash then raise exception 'Prefiks % već postoji u brojevima druge vrste dokumenta', v; end if;
  end loop;
  update doc_prefixes set prefix=v, updated_at=now() where code=p_code;
  insert into audit_logs(action, entity, details) values('update', 'doc_prefix', jsonb_build_object('code', p_code, 'from', old, 'to', v));
end $$;

revoke execute on function set_doc_prefix(text, text) from public, anon;
grant execute on function set_doc_prefix(text, text) to authenticated;
