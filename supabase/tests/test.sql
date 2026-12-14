-- Database tests for the WMS: roles, RLS, atomic stock functions, requisitions, delivery notes, reversals.
-- Run with supabase/tests/run.sh against a THROWAWAY local Postgres (never a real project).
\set ON_ERROR_STOP 0
\pset tuples_only on
drop schema if exists test cascade; create schema test;
create table test.results(n serial, name text, ok boolean, detail text);
create function test.ok(p_name text, p_sql text) returns void language plpgsql as $$
begin execute p_sql; insert into test.results(name,ok) values(p_name,true);
exception when others then insert into test.results(name,ok,detail) values(p_name,false,sqlerrm); end $$;
create function test.fails(p_name text, p_sql text, p_expect text default null) returns void language plpgsql as $$
begin execute p_sql; insert into test.results(name,ok,detail) values(p_name,false,'expected an error but it succeeded');
exception when others then
  if p_expect is null or sqlerrm ilike '%'||p_expect||'%' then insert into test.results(name,ok) values(p_name,true);
  else insert into test.results(name,ok,detail) values(p_name,false,'wrong error: '||sqlerrm); end if; end $$;
create function test.eq(p_name text, p_sql text, p_expected text) returns void language plpgsql as $$
declare v text; begin execute p_sql into v;
  insert into test.results(name,ok,detail) values(p_name, v is not distinct from p_expected, case when v is not distinct from p_expected then null else 'got '||coalesce(v,'NULL')||', expected '||p_expected end);
exception when others then insert into test.results(name,ok,detail) values(p_name,false,sqlerrm); end $$;
create function test.blocked(p_name text, p_sql text) returns void language plpgsql as $$
declare n bigint; begin execute p_sql; get diagnostics n = row_count;
  insert into test.results(name,ok,detail) values(p_name, n=0, case when n=0 then null else 'changed '||n||' rows' end);
exception when others then insert into test.results(name,ok) values(p_name,true); end $$;
grant execute on function test.blocked(text,text) to authenticated, anon;
grant usage on schema test to authenticated, anon; grant all on all tables in schema test to authenticated, anon; grant usage on all sequences in schema test to authenticated, anon;
grant execute on all functions in schema test to authenticated, anon;

-- users (trigger creates profiles as majstor), then set roles as superuser
insert into auth.users(email,email_confirmed_at,raw_user_meta_data) values
 ('admin@t',now(),'{"full_name":"Admin"}'),('mag@t',now(),'{"full_name":"Magacioner"}'),('maj@t',now(),'{"full_name":"Majstor"}'),
 ('voz@t',now(),'{"full_name":"Vozac"}'),('voz2@t',now(),'{"full_name":"Vozac Dva"}'),('off@t',now(),'{"full_name":"Deaktiviran"}');
update profiles set role='administrator' where full_name='Admin';
update profiles set role='magacioner' where full_name='Magacioner';
update profiles set role='vozac' where full_name in ('Vozac','Vozac Dva');
update profiles set role='magacioner', active=false where full_name='Deaktiviran';
select id as admin from auth.users where email='admin@t' \gset
select id as mag from auth.users where email='mag@t' \gset
select id as maj from auth.users where email='maj@t' \gset
select id as voz from auth.users where email='voz@t' \gset
select id as voz2 from auth.users where email='voz2@t' \gset
select id as off from auth.users where email='off@t' \gset
\set as_admin 'reset role; select set_config(''request.jwt.claim.sub'', :''admin'', false); set role authenticated;'
\set as_mag 'reset role; select set_config(''request.jwt.claim.sub'', :''mag'', false); set role authenticated;'
\set as_maj 'reset role; select set_config(''request.jwt.claim.sub'', :''maj'', false); set role authenticated;'
\set as_voz 'reset role; select set_config(''request.jwt.claim.sub'', :''voz'', false); set role authenticated;'
\set as_voz2 'reset role; select set_config(''request.jwt.claim.sub'', :''voz2'', false); set role authenticated;'
\set as_off 'reset role; select set_config(''request.jwt.claim.sub'', :''off'', false); set role authenticated;'
\set as_anon 'reset role; select set_config(''request.jwt.claim.sub'', '''', false); set role anon;'

select test.eq('trigger created 6 profiles','select count(*)::text from profiles','6');

-- setup lists as staff (also tests staff_write policies)
:as_mag
select test.ok('mag creates warehouse','insert into warehouses(code,name) values(''MAG1'',''Glavni'')');
select test.ok('mag creates location A','insert into storage_locations(warehouse_id,code,loc_type) select id,''MAG1-A-01'',''bin'' from warehouses where code=''MAG1''');
select test.ok('mag creates location B','insert into storage_locations(warehouse_id,code,loc_type) select id,''MAG1-B-01'',''bin'' from warehouses where code=''MAG1''');
select test.ok('mag creates manufacturer','insert into manufacturers(name) values(''Wurth'')');
select test.ok('mag creates category','insert into product_categories(name) values(''Vijci'')');
:as_maj
select test.fails('majstor cannot create warehouse','insert into warehouses(code,name) values(''X'',''X'')');
select test.fails('majstor cannot create manufacturer','insert into manufacturers(name) values(''Z'')');

-- receiving
:as_mag
select (select id from storage_locations where code='MAG1-A-01') as loca \gset
select (select id from storage_locations where code='MAG1-B-01') as locb \gset
select (select id from manufacturers where name='Wurth') as mf \gset
select (select id from product_categories where name='Vijci') as cat \gset
select test.ok('mag receives goods (new products)', format($q$select receive_goods('Wurth d.o.o.', '[{"sku":"S1","name":"Srafovi M5","manufacturer_id":"%s","category_id":"%s","location_id":"%s","unit":"kom","qty":100},{"sku":"S2","name":"Navrtke","manufacturer_id":"","location_id":"%s","unit":"kom","qty":50.5}]'::jsonb)$q$, :'mf', :'cat', :'loca', :'locb'));
select test.eq('stock S1 = 100','select sum(quantity)::text from stock_balances b join products p on p.id=b.product_id where p.sku=''S1''','100.000');
select test.eq('product without manufacturer created','select (manufacturer_id is null)::text from products where sku=''S2''','true');
select test.eq('receipt number is sequential','select number from goods_receipts order by created_at limit 1','PR-'||extract(year from now())::int||'-00001');
select test.fails('receive with missing location', format($q$select receive_goods('', '[{"sku":"S3","name":"x","location_id":"","unit":"kom","qty":1}]'::jsonb)$q$), 'lokaciju');
select test.fails('receive with qty 0', format($q$select receive_goods('', '[{"sku":"S3","name":"x","location_id":"%s","unit":"kom","qty":0}]'::jsonb)$q$, :'loca'));
select test.eq('failed receive left no product S3','select count(*)::text from products where sku=''S3''','0');
select test.eq('failed receives left no extra receipts','select count(*)::text from goods_receipts','1');
:as_maj
select test.fails('majstor cannot receive goods', format($q$select receive_goods('', '[{"sku":"S9","name":"x","location_id":"%s","unit":"kom","qty":1}]'::jsonb)$q$, :'loca'),'Not authorized');
:as_off
select test.fails('deactivated user cannot receive', format($q$select receive_goods('', '[{"sku":"S9","name":"x","location_id":"%s","unit":"kom","qty":1}]'::jsonb)$q$, :'loca'),'Not authorized');
:as_anon
select test.fails('anon cannot call receive_goods', format($q$select receive_goods('', '[{"sku":"S9","name":"x","location_id":"%s","unit":"kom","qty":1}]'::jsonb)$q$, :'loca'),'permission denied');

-- direct writes must be impossible
:as_maj
select test.blocked('majstor cannot insert stock_movements','insert into stock_movements(product_id,to_location,quantity,type) select id,null,1,''receipt'' from products limit 1');
select test.blocked('majstor cannot write stock_balances','update stock_balances set quantity=9999');
select test.eq('majstor sees no ledger rows','select count(*)::text from stock_movements','0');
select test.eq('majstor sees no movement_history','select count(*)::text from movement_history','0');
select test.eq('majstor can read stock balances','select (count(*)>0)::text from stock_balances','true');
:as_mag
select test.blocked('staff cannot update stock_balances directly','update stock_balances set quantity=9999');
select test.blocked('staff cannot edit the ledger','update stock_movements set quantity=1');
select test.blocked('staff cannot delete from the ledger','delete from stock_movements');
select test.fails('staff cannot flip receipt to draft->confirmed directly','insert into goods_receipts(supplier,status,warehouse_id) select ''x'',''confirmed'',id from warehouses');

-- issuing
select (select id from products where sku='S1') as p1 \gset
select (select id from products where sku='S2') as p2 \gset
select test.fails('issue more than stock', format($q$select issue_goods('Radionica','test','[{"product_id":"%s","qty":101}]'::jsonb)$q$, :'p1'),'Nedovoljno');
select test.eq('failed issue changed nothing','select sum(quantity)::text from stock_balances where product_id='''||:'p1'||'''','100.000');
select test.eq('failed issue left no outgoing doc','select count(*)::text from outgoing_transactions','0');
select test.fails('multi-line issue is all-or-nothing', format($q$select issue_goods('R','t','[{"product_id":"%s","qty":10},{"product_id":"%s","qty":999}]'::jsonb)$q$, :'p1', :'p2'));
select test.eq('...first line was rolled back too','select sum(quantity)::text from stock_balances where product_id='''||:'p1'||'''','100.000');
select test.ok('issue 30 of S1', format($q$select issue_goods('Radionica','servis','[{"product_id":"%s","qty":30}]'::jsonb)$q$, :'p1'));
select test.eq('S1 now 70','select sum(quantity)::text from stock_balances where product_id='''||:'p1'||'''','70.000');
select test.eq('outgoing number IR','select number from outgoing_transactions limit 1','IR-'||extract(year from now())::int||'-00001');

-- requisitions
:as_maj
select test.ok('majstor creates requisition', format($q$select create_requisition('Radionica 1','high',null,'servis','[{"product_id":"%s","qty":40},{"product_id":"%s","qty":5}]'::jsonb)$q$, :'p1', :'p2'));
select (select id from requisitions order by created_at desc limit 1) as r1 \gset
select test.eq('majstor sees own requisition','select count(*)::text from requisitions','1');
select test.fails('majstor cannot approve', format($q$select approve_requisition('%s','[]'::jsonb)$q$, :'r1'),'Not authorized');
select test.fails('majstor cannot issue', format($q$select issue_requisition('%s','[]'::jsonb)$q$, :'r1'),'Not authorized');
select test.blocked('majstor cannot set own status directly','update requisitions set status=''approved''');
select test.blocked('majstor cannot raise approved qty directly','update requisition_items set approved=1000');
:as_mag
select (select id from requisition_items where requisition_id=:'r1' and product_id=:'p1') as i1 \gset
select (select id from requisition_items where requisition_id=:'r1' and product_id=:'p2') as i2 \gset
select test.fails('cannot issue before approval', format($q$select issue_requisition('%s','[{"item_id":"%s","qty":1}]'::jsonb)$q$, :'r1', :'i1'),'ne mo');
select test.fails('approve with nothing approved', format($q$select approve_requisition('%s','[{"item_id":"%s","approved":0},{"item_id":"%s","approved":0}]'::jsonb)$q$, :'r1', :'i1', :'i2'),'bar jednu');
select test.ok('mag approves (item1 30 of 40, item2 5)', format($q$select approve_requisition('%s','[{"item_id":"%s","approved":30},{"item_id":"%s","approved":999}]'::jsonb)$q$, :'r1', :'i1', :'i2'));
select test.eq('approved capped at requested','select approved::text from requisition_items where id='''||:'i2'||'''','5.000');
select test.eq('status approved','select status::text from requisitions where id='''||:'r1'||'''','approved');
select test.fails('cannot approve twice', format($q$select approve_requisition('%s','[]'::jsonb)$q$, :'r1'),'nije na');
select test.fails('issue above approved', format($q$select issue_requisition('%s','[{"item_id":"%s","qty":31}]'::jsonb)$q$, :'r1', :'i1'),'prelazi');
select test.ok('partial issue 20 of item1', format($q$select issue_requisition('%s','[{"item_id":"%s","qty":20}]'::jsonb)$q$, :'r1', :'i1'));
select test.eq('status partially_issued','select status::text from requisitions where id='''||:'r1'||'''','partially_issued');
select test.eq('stock S1 = 50','select sum(quantity)::text from stock_balances where product_id='''||:'p1'||'''','50.000');
select test.fails('issue above remaining approved', format($q$select issue_requisition('%s','[{"item_id":"%s","qty":11}]'::jsonb)$q$, :'r1', :'i1'),'prelazi');
select test.ok('finish issuing (10 + 5)', format($q$select issue_requisition('%s','[{"item_id":"%s","qty":10},{"item_id":"%s","qty":5}]'::jsonb)$q$, :'r1', :'i1', :'i2'));
select test.eq('status issued','select status::text from requisitions where id='''||:'r1'||'''','issued');
select test.eq('S1 = 40, S2 = 45.5','select (select sum(quantity) from stock_balances where product_id='''||:'p1'||''')::text||'' ''||(select sum(quantity) from stock_balances where product_id='''||:'p2'||''')::text','40.000 45.500');
select test.eq('requisition issues made outgoing docs','select count(*)::text from outgoing_transactions where requisition_id='''||:'r1'||'''','2');
-- self approval
select test.ok('mag creates own requisition', format($q$select create_requisition(null,'normal',null,null,'[{"product_id":"%s","qty":1}]'::jsonb)$q$, :'p1'));
select (select id from requisitions where requester_id=:'mag' limit 1) as r2 \gset
select (select id from requisition_items where requisition_id=:'r2') as i3 \gset
select test.ok('magacioner approves own requisition (0014)', format($q$select approve_requisition('%s','[{"item_id":"%s","approved":1}]'::jsonb)$q$, :'r2', :'i3'));
select test.eq('own approval recorded', format('select status::text || '':'' || (approved_by=%L::uuid)::text from requisitions where id=%L', :'mag', :'r2'), 'approved:true');
:as_voz
select test.fails('vozac cannot approve', format($q$select approve_requisition('%s','[]'::jsonb)$q$, :'r2'),'Not authorized');
:as_maj
select test.fails('majstor cannot cancel others', format($q$select cancel_requisition('%s')$q$, :'r2'),'Not authorized');
select test.ok('majstor creates 2nd requisition', format($q$select create_requisition(null,'normal',null,null,'[{"product_id":"%s","qty":2}]'::jsonb)$q$, :'p1'));
select (select id from requisitions where requester_id=:'maj' order by created_at desc limit 1) as r3 \gset
select test.ok('majstor cancels own waiting requisition', format($q$select cancel_requisition('%s')$q$, :'r3'));
select test.fails('cannot cancel an issued requisition', format($q$select cancel_requisition('%s')$q$, :'r1'),'zatvoreno');

-- delivery notes
:as_mag
select test.fails('delivery note needs recipient', format($q$select create_delivery_note('', null, null, null, null, null, true, '[{"product_id":"%s","qty":1}]'::jsonb)$q$, :'p1'),'Primalac');
select test.fails('driver must be a vozac', format($q$select create_delivery_note('Kupac', '%s', null, null, null, null, true, '[{"product_id":"%s","qty":1}]'::jsonb)$q$, :'maj', :'p1'),'vozač');
select test.ok('create delivery note for voz', format($q$select create_delivery_note('Kupac Beograd', '%s', 'BG-1', '%s', null, 'hitno', true, '[{"product_id":"%s","qty":20}]'::jsonb)$q$, :'voz', :'r1', :'p1'));
select (select id from delivery_notes limit 1) as d1 \gset
select test.eq('note number OT','select number from delivery_notes where id='''||:'d1'||'''','OT-'||extract(year from now())::int||'-00001');
select test.eq('delivery note did not touch stock','select sum(quantity)::text from stock_balances where product_id='''||:'p1'||'''','40.000');
select test.fails('staff cannot insert delivery note directly',$q$insert into delivery_notes(recipient) values('x')$q$);
select test.blocked('staff cannot change status directly',$q$update delivery_notes set status='delivered'$q$);
:as_voz2
select test.eq('other driver sees none','select count(*)::text from delivery_notes','0');
select test.fails('other driver cannot change it', format($q$select set_delivery_status('%s','collected')$q$, :'d1'),'Not authorized');
:as_voz
select test.eq('assigned driver sees it','select count(*)::text from delivery_notes','1');
select test.eq('driver can read note items','select count(*)::text from delivery_note_items','1');
select test.fails('driver cannot skip to delivered', format($q$select set_delivery_status('%s','delivered')$q$, :'d1'),'Nedozvoljena');
select test.fails('driver cannot cancel', format($q$select set_delivery_status('%s','cancelled')$q$, :'d1'),'Not authorized');
select test.blocked('driver cannot update table directly',$q$update delivery_notes set status='delivered'$q$);
select test.ok('driver collects with note', format($q$select set_delivery_status('%s','collected','preuzeto u 9h')$q$, :'d1'));
select test.eq('collected_by recorded', format('select (collected_by=%L::uuid)::text from delivery_notes', :'voz'),'true');
select test.eq('driver note stored','select driver_note from delivery_notes','preuzeto u 9h');
:as_mag
select test.fails('magacioner cannot mark a driver''s note delivered', format($q$select set_delivery_status('%s','delivered')$q$, :'d1'),'samo vozač');
:as_voz
select test.ok('driver sets in transit', format($q$select set_delivery_status('%s','in_transit')$q$, :'d1'));
:as_mag
select test.fails('magacioner cannot deliver from in transit', format($q$select set_delivery_status('%s','delivered')$q$, :'d1'),'samo vozač');
:as_admin
:as_voz2
select test.fails('other driver cannot deliver', format($q$select set_delivery_status('%s','delivered')$q$, :'d1'),'Not authorized');
:as_voz
select test.ok('driver delivers', format($q$select set_delivery_status('%s','delivered')$q$, :'d1'));
select test.eq('delivered status stored','select status::text from delivery_notes','delivered');
select test.fails('delivered is final', format($q$select set_delivery_status('%s','in_transit')$q$, :'d1'),'Nedozvoljena');
:as_maj
select test.eq('majstor sees no delivery notes','select count(*)::text from delivery_notes','0');

-- history + reversal
:as_mag
select test.eq('history shows doc numbers','select count(*)::text from movement_history where doc_number is not null','6');
select test.eq('history shows user names','select count(*)::text from movement_history where user_name is null','0');
select (select id from movement_history where type='issue' and doc_type='outgoing' and sku='S1') as mrec \gset
select (select id from movement_history where doc_type='requisition' limit 1) as mreq \gset
select test.fails('magacioner cannot reverse', format($q$select reverse_movement('%s','x')$q$, :'mrec'),'Administrator');
:as_admin
select test.fails('reverse needs a reason', format($q$select reverse_movement('%s','')$q$, :'mrec'),'Razlog');
select test.fails('requisition issue cannot be reversed', format($q$select reverse_movement('%s','x')$q$, :'mreq'),'trebovanju');
select test.ok('admin reverses the outgoing issue of S1', format($q$select reverse_movement('%s','pogresan unos')$q$, :'mrec'));
select test.eq('S1 stock after reversing the issue = 70','select sum(quantity)::text from stock_balances where product_id='''||:'p1'||'''','70.000');
select test.fails('cannot reverse twice', format($q$select reverse_movement('%s','jos jednom')$q$, :'mrec'),'već');
select test.eq('reversal is linked','select (reverses is not null)::text from movement_history where type=''reversal''','true');
select test.eq('original shows reversed_by','select (reversed_by is not null)::text from movement_history where id='''||:'mrec'||'''','true');
:as_mag
select test.ok('mag receives REV', format($q$select receive_goods('', '[{"sku":"REV","name":"Za storno","location_id":"%s","unit":"kom","qty":7}]'::jsonb)$q$, :'loca'));
:as_admin
select (select id from movement_history where type='receipt' and sku='REV') as mrev \gset
select test.ok('admin reverses an untouched receipt', format($q$select reverse_movement('%s','pogresan prijem')$q$, :'mrev'));
select test.eq('REV stock back to 0','select coalesce(sum(quantity),0)::numeric(14,0)::text from stock_balances b join products p on p.id=b.product_id where p.sku=''REV''','0');
select (select id from movement_history where type='receipt' and sku='S1') as mrec1 \gset
select test.fails('cannot reverse receipt when stock already left', format($q$select reverse_movement('%s','x')$q$, :'mrec1'),'Insufficient');
select test.fails('cannot reverse a reversal', format($q$select reverse_movement('%s','x')$q$, (select id from stock_movements where type='reversal' limit 1)),'Storno');

-- delete product
:as_mag
select test.ok('mag creates empty product', format($q$select receive_goods('', '[{"sku":"TMP","name":"Privremeni","location_id":"%s","unit":"kom","qty":3}]'::jsonb)$q$, :'loca'));
select (select id from products where sku='TMP') as ptmp \gset
select test.fails('cannot delete product with stock', format($q$select delete_product('%s')$q$, :'ptmp'),'zalihu');
select test.ok('issue it all', format($q$select issue_goods('x','y','[{"product_id":"%s","qty":3}]'::jsonb)$q$, :'ptmp'));
select test.eq('product with history is archived', format($q$select delete_product('%s')$q$, :'ptmp'),'archived');
select test.eq('archived product inactive','select active::text from products where sku=''TMP''','false');
select test.eq('history is preserved after archive','select count(*)::text from movement_history where sku=''TMP''','2');
select test.ok('receiving archived SKU restores it', format($q$select receive_goods('', '[{"sku":"TMP","name":"Privremeni","location_id":"%s","unit":"kom","qty":1}]'::jsonb)$q$, :'loca'));
select test.eq('...and it is active again','select active::text from products where sku=''TMP''','true');
reset role;
insert into products(sku,name,unit) values('NOHIST','Bez istorije','kom');
:as_mag
select test.eq('product without history is deleted','select delete_product(id)::text from products where sku=''NOHIST''','deleted');
select test.eq('...and is gone','select count(*)::text from products where sku=''NOHIST''','0');
select test.ok('mag edits product', format($q$select update_product('%s','{"name":"Srafovi M5 novi","sku":"S1","unit":"kom","min_stock":"20","manufacturer_id":"%s"}'::jsonb)$q$, :'p1', :'mf'));
select test.fails('edit to duplicate SKU', format($q$select update_product('%s','{"name":"x","sku":"S2","unit":"kom"}'::jsonb)$q$, :'p1'),'duplicate');
:as_maj
select test.fails('majstor cannot edit product', format($q$select update_product('%s','{"name":"hack","sku":"S1","unit":"kom"}'::jsonb)$q$, :'p1'),'Not authorized');
select test.fails('majstor cannot delete product', format($q$select delete_product('%s')$q$, :'p1'),'Not authorized');

-- user management, company settings, audit view
:as_admin
select test.eq('profiles keep the e-mail','select email from profiles where full_name=''Magacioner''','mag@t');
select test.ok('admin promotes majstor to magacioner', format($q$select set_user_role('%s','magacioner')$q$, :'maj'));
select test.eq('role changed','select role::text from profiles where id='''||:'maj'||'''','magacioner');
select test.ok('admin sets it back', format($q$select set_user_role('%s','majstor')$q$, :'maj'));
select test.fails('admin cannot change own role', format($q$select set_user_role('%s','majstor')$q$, :'admin'),'sopstvenu');
select test.fails('admin cannot deactivate self', format($q$select set_user_active('%s',false)$q$, :'admin'),'sopstveni');
select test.blocked('admin cannot write profiles directly',$q$update profiles set role='majstor' where full_name='Admin'$q$);
select test.eq('admin still administrator','select role::text from profiles where full_name=''Admin''','administrator');
select test.ok('admin deactivates a driver', format($q$select set_user_active('%s',false)$q$, :'voz2'));
select test.ok('admin reactivates the driver', format($q$select set_user_active('%s',true)$q$, :'voz2'));
select test.ok('admin renames a user', format($q$select set_user_name('%s','Vozac Dva Novi')$q$, :'voz2'));
select test.fails('empty name refused', format($q$select set_user_name('%s','  ')$q$, :'voz2'),'obavezno');
select test.fails('unknown user refused', $q$select set_user_role('00000000-0000-0000-0000-000000000000','majstor')$q$,'ne postoji');
select test.ok('admin saves company', $q$select save_company('Test d.o.o.','Ulica 1, Beograd','123456789','011 123')$q$);
select test.eq('company saved','select name||'' | ''||address||'' | ''||tax_id from company_settings','Test d.o.o. | Ulica 1, Beograd | 123456789');
select test.fails('company needs a name', $q$select save_company('','x','','')$q$,'obavezan');
select test.blocked('company cannot be written directly',$q$update company_settings set name='hack'$q$);
select test.eq('audit view has user names','select (count(*) filter (where user_name is not null) > 0)::text from audit_history','true');
select test.eq('role change is in the audit trail','select (count(*)>=2)::text from audit_history where action=''set_role''','true');
:as_mag
select test.fails('magacioner cannot change roles', format($q$select set_user_role('%s','administrator')$q$, :'maj'),'Administrator');
select test.fails('magacioner cannot deactivate', format($q$select set_user_active('%s',false)$q$, :'maj'),'Administrator');
select test.fails('magacioner cannot save company', $q$select save_company('x','','','')$q$,'Administrator');
select test.eq('magacioner sees no audit rows','select count(*)::text from audit_history','0');
select test.eq('magacioner can read company','select name from company_settings','Test d.o.o.');
:as_maj
select test.fails('majstor cannot change roles', format($q$select set_user_role('%s','administrator')$q$, :'maj'),'Administrator');
select test.eq('majstor can read company (for PDFs)','select count(*)::text from company_settings','1');
select test.eq('majstor cannot see other profiles','select count(*)::text from profiles where id<>'''||:'maj'||'''','0');
:as_anon
select test.fails('anon cannot call set_user_role', format($q$select set_user_role('%s','administrator')$q$, :'maj'),'permission denied');
:as_off
select test.fails('deactivated user cannot call admin functions', format($q$select set_user_role('%s','administrator')$q$, :'maj'),'Administrator');
-- a second administrator may demote the first, but nobody can demote themselves
reset role;
update profiles set role='administrator' where full_name='Magacioner';
:as_mag
select test.ok('2nd admin demotes the 1st', format($q$select set_user_role('%s','majstor')$q$, :'admin'));
select test.fails('an admin still cannot demote self', format($q$select set_user_role('%s','majstor')$q$, :'mag'),'sopstvenu');
reset role;
update profiles set role='magacioner' where full_name='Magacioner';
update profiles set role='administrator' where full_name='Admin';

-- dashboard
:as_mag
select test.ok('mag receives LOW product', format($q$select receive_goods('', '[{"sku":"LOW","name":"Malo zalihe","location_id":"%s","unit":"kom","qty":5}]'::jsonb)$q$, :'loca'));
select (select id from products where sku='LOW') as plow \gset
select test.eq('low_stock before minimum is set', $q$select (dashboard_stats(7, date_trunc('day', now()), 'Europe/Belgrade')->>'low_stock')$q$, '0');
select test.ok('set LOW minimum to 100', format($q$select update_product('%s','{"name":"Malo zalihe","sku":"LOW","unit":"kom","min_stock":"100"}'::jsonb)$q$, :'plow'));
select test.eq('low_stock counts it', $q$select (dashboard_stats(7, date_trunc('day', now()), 'Europe/Belgrade')->>'low_stock')$q$, '1');
select test.eq('active_products matches', $q$select (dashboard_stats(7, date_trunc('day', now()), 'Europe/Belgrade')->>'active_products') = (select count(*)::text from products where active)$q$, 'true');
select test.eq('daily has one entry per day (7)', $q$select jsonb_array_length(dashboard_stats(7, date_trunc('day', now()), 'Europe/Belgrade')->'daily')::text$q$, '7');
select test.eq('daily clamps to 90', $q$select jsonb_array_length(dashboard_stats(500, date_trunc('day', now()), 'Europe/Belgrade')->'daily')::text$q$, '90');
select test.eq('today receipts counted', $q$select ((dashboard_stats(7, date_trunc('day', now()), 'Europe/Belgrade')->>'receipts_today')::int > 0)::text$q$, 'true');
select test.eq('last daily day has receipt movements', $q$select ((dashboard_stats(7, date_trunc('day', now()), 'UTC')->'daily'->-1->>'receipts')::int > 0)::text$q$, 'true');
select test.eq('most requested is S1 (2 live requisitions, cancelled one excluded)', $q$select dashboard_stats(30, date_trunc('day', now()), 'UTC')->'frequent'->0->>'sku' || ':' || (dashboard_stats(30, date_trunc('day', now()), 'UTC')->'frequent'->0->>'requisitions')$q$, 'S1:2');
select test.eq('stock_by_unit lists units', $q$select (jsonb_array_length(dashboard_stats(7, date_trunc('day', now()), 'UTC')->'stock_by_unit') >= 1)::text$q$, 'true');
select test.fails('bad time zone is refused', $q$select dashboard_stats(7, now(), 'Not/AZone')$q$);
:as_maj
select test.fails('majstor cannot read dashboard', $q$select dashboard_stats(7, now(), 'UTC')$q$,'Not authorized');
:as_anon
select test.fails('anon cannot read dashboard', $q$select dashboard_stats(7, now(), 'UTC')$q$,'permission denied');

-- reports (0011). State here: S1 70 @A (min 20), S2 45.5 @B, TMP 1 @A, LOW 5 @A (min 100), REV 0 (receipt reversed);
-- requisitions: r1 Radionica 1 issued (2 lines), r2 approved (1 line, nothing issued), r3 cancelled.
:as_mag
select test.eq('stock report: one row per product x location with stock', $q$select count(*)::text from report_stock()$q$, '4');
select test.eq('stock report total equals balances', $q$select ((select sum(quantity) from report_stock()) = (select sum(quantity) from stock_balances))::text$q$, 'true');
select test.eq('stock report location filter', format($q$select string_agg(sku, ',') from report_stock(p_location => '%s')$q$, :'locb'), 'S2');
select test.eq('stock report product_total', $q$select product_total::text from report_stock() where sku='S1'$q$, '70.000');
select test.eq('stock report hides empty products by default', $q$select count(*)::text from report_stock() where sku='REV'$q$, '0');
select test.eq('stock report can list empty products', $q$select quantity::text || ':' || (location_code is null)::text from report_stock(p_only_in_stock => false) where sku='REV'$q$, '0:true');
select test.eq('stock report search by SKU', $q$select string_agg(sku, ',') from report_stock(p_q => 's1')$q$, 'S1');
select test.eq('stock report search treats % literally', $q$select count(*)::text from report_stock(p_q => '%')$q$, '0');
select test.eq('low stock lists LOW with shortage', $q$select string_agg(sku || ':' || shortage::text, ',') from report_low_stock()$q$, 'LOW:95.000');
select test.eq('low stock shows where the rest is', $q$select locations->0->>'code' from report_low_stock()$q$, 'MAG1-A-01');
select test.eq('movements S1 today: received, issued, net (reversed issue netted out)', $q$select receipts::text||':'||issues::text||':'||net::text from report_movements((now() at time zone 'UTC')::date, (now() at time zone 'UTC')::date, 'UTC') where sku='S1'$q$, '100.000:30.000:70.000');
select test.eq('movements S1 line counts exclude reversals', $q$select receipt_lines::text||':'||issue_lines::text from report_movements((now() at time zone 'UTC')::date, (now() at time zone 'UTC')::date, 'UTC') where sku='S1'$q$, '1:3');
select test.eq('movements: reversed receipt nets to 0', $q$select receipts::text from report_movements((now() at time zone 'UTC')::date, (now() at time zone 'UTC')::date, 'UTC') where sku='REV'$q$, '0.000');
select test.eq('movements: net per product equals current stock (all time)', $q$select count(*)::text from report_movements('2000-01-01', (now() at time zone 'UTC')::date + 1, 'UTC') r full join (select product_id, sum(quantity) q from stock_balances group by 1) b using(product_id) where coalesce(r.net,0) <> coalesce(b.q,0)$q$, '0');
select test.eq('movements: earlier period is empty', $q$select count(*)::text from report_movements('2000-01-01', '2000-12-31', 'UTC')$q$, '0');
select test.eq('movements: unknown warehouse is empty', $q$select count(*)::text from report_movements('2000-01-01', (now() at time zone 'UTC')::date, 'UTC', gen_random_uuid())$q$, '0');
select test.fails('movements: from after to is refused', $q$select * from report_movements('2026-02-01', '2026-01-01', 'UTC')$q$, 'posle');
select test.fails('movements: bad time zone is refused', $q$select * from report_movements('2026-01-01', '2026-01-02', 'Not/AZone')$q$);
select test.eq('requisitions grouped by department and status', $q$select count(*)::text from report_requisitions((now() at time zone 'UTC')::date - 1, (now() at time zone 'UTC')::date, 'UTC')$q$, '3');
select test.eq('requisitions status filter', $q$select department||':'||requisitions||':'||lines||':'||lines_to_issue from report_requisitions((now() at time zone 'UTC')::date, (now() at time zone 'UTC')::date, 'UTC', 'issued')$q$, 'Radionica 1:1:2:0');
select test.eq('requisitions: approved lines still to issue', $q$select lines_to_issue::text from report_requisitions((now() at time zone 'UTC')::date, (now() at time zone 'UTC')::date, 'UTC', 'approved')$q$, '1');
select test.eq('requisitions department filter (contains, any case)', $q$select count(*)::text from report_requisitions((now() at time zone 'UTC')::date, (now() at time zone 'UTC')::date, 'UTC', null, 'radion')$q$, '1');
select test.fails('requisitions: unknown status is refused', $q$select * from report_requisitions('2026-01-01', '2026-01-02', 'UTC', 'nope')$q$, 'req_status');
:as_admin
select test.eq('admin can read reports', $q$select count(*)::text from report_low_stock()$q$, '1');
:as_maj
select test.fails('majstor cannot read stock report', $q$select * from report_stock()$q$, 'Not authorized');
select test.fails('majstor cannot read low stock report', $q$select * from report_low_stock()$q$, 'Not authorized');
select test.fails('majstor cannot read movements report', $q$select * from report_movements('2026-01-01', '2026-01-02', 'UTC')$q$, 'Not authorized');
select test.fails('majstor cannot read requisitions report', $q$select * from report_requisitions('2026-01-01', '2026-01-02', 'UTC')$q$, 'Not authorized');
select test.fails('majstor cannot call the report helper', $q$select report_like('x')$q$, 'permission denied');
:as_voz
select test.fails('vozac cannot read stock report', $q$select * from report_stock()$q$, 'Not authorized');
:as_off
select test.fails('deactivated user cannot read reports', $q$select * from report_low_stock()$q$, 'Not authorized');
:as_anon
select test.fails('anon cannot read stock report', $q$select * from report_stock()$q$, 'permission denied');
select test.fails('anon cannot read requisitions report', $q$select * from report_requisitions('2026-01-01', '2026-01-02', 'UTC')$q$, 'permission denied');

-- delivery without a driver (0012): staff may close it
:as_mag
select create_delivery_note('Kupac preuzima', null, null, null, null, null, true, format('[{"product_id":"%s","qty":1}]', :'p1')::jsonb) as d2 \gset
select test.ok('no-driver note: ready', format($q$select set_delivery_status('%s','ready')$q$, :'d2'));
select test.ok('no-driver note: collected', format($q$select set_delivery_status('%s','collected')$q$, :'d2'));
select test.ok('no-driver note: staff marks delivered', format($q$select set_delivery_status('%s','delivered')$q$, :'d2'));
:as_anon
select test.fails('anon cannot change delivery status', format($q$select set_delivery_status('%s','delivered')$q$, :'d2'), 'permission denied');

-- admin closes a note that has a driver (0015)
:as_mag
select create_delivery_note('Kupac Novi Sad', :'voz', null, null, null, null, true, format('[{"product_id":"%s","qty":1}]', :'p1')::jsonb) as d3 \gset
select test.ok('d3: ready', format($q$select set_delivery_status('%s','ready')$q$, :'d3'));
:as_admin
select test.fails('admin cannot deliver from ready', format($q$select set_delivery_status('%s','delivered')$q$, :'d3'),'Nedozvoljena');
:as_mag
select test.ok('d3: collected', format($q$select set_delivery_status('%s','collected')$q$, :'d3'));
select test.fails('magacioner cannot deliver a driver''s note from collected', format($q$select set_delivery_status('%s','delivered')$q$, :'d3'),'ili administrator');
:as_voz
select test.ok('d3: driver sets in transit', format($q$select set_delivery_status('%s','in_transit')$q$, :'d3'));
:as_mag
select test.fails('magacioner still cannot deliver from in transit', format($q$select set_delivery_status('%s','delivered')$q$, :'d3'),'samo vozač');
:as_maj
select test.fails('majstor cannot deliver', format($q$select set_delivery_status('%s','delivered')$q$, :'d3'),'Not authorized');
:as_off
select test.fails('deactivated user cannot deliver', format($q$select set_delivery_status('%s','delivered')$q$, :'d3'),'Not authorized');
:as_anon
select test.fails('anon cannot deliver d3', format($q$select set_delivery_status('%s','delivered')$q$, :'d3'), 'permission denied');
:as_admin
select test.ok('admin delivers from in transit', format($q$select set_delivery_status('%s','delivered')$q$, :'d3'));
select test.eq('d3 delivered', format('select status::text from delivery_notes where id=%L', :'d3'),'delivered');
select test.eq('d3 status change audited', format($q$select count(*)::text from audit_logs where entity='delivery_note' and entity_id=%L and details->>'status'='delivered'$q$, :'d3'),'1');
select test.fails('d3 delivered is final', format($q$select set_delivery_status('%s','in_transit')$q$, :'d3'),'Nedozvoljena');
:as_mag
select create_delivery_note('Kupac Niš', :'voz', null, null, null, null, true, format('[{"product_id":"%s","qty":1}]', :'p1')::jsonb) as d4 \gset
select test.ok('d4: ready', format($q$select set_delivery_status('%s','ready')$q$, :'d4'));
select test.ok('d4: collected', format($q$select set_delivery_status('%s','collected')$q$, :'d4'));
:as_admin
select test.ok('admin delivers a driver''s note from collected', format($q$select set_delivery_status('%s','delivered')$q$, :'d4'));
select test.eq('d4 delivered', format('select status::text from delivery_notes where id=%L', :'d4'),'delivered');

-- stock counts (0013). Stock here: S1 70 @A, S2 45.5 @B, TMP 1 @A, LOW 5 @A
:as_mag
select (select id from warehouses where code='MAG1') as wh \gset
:as_maj
select test.fails('majstor cannot start a count', format($q$select start_stock_count('%s')$q$, :'wh'), 'Not authorized');
:as_mag
select start_stock_count(:'wh') as c1 \gset
select test.eq('count number PO', format('select number from stock_counts where id=%L', :'c1'), 'PO-'||extract(year from now())::int||'-00001');
select test.eq('count lists every stocked line of the warehouse', format($q$select ((select count(*) from stock_count_items where count_id=%L) = (select count(*) from stock_balances b join storage_locations l on l.id=b.location_id where l.warehouse_id=%L and b.quantity>0))::text$q$, :'c1', :'wh'), 'true');
select test.eq('count expected is a snapshot of stock', format($q$select expected::text from stock_count_items i join products p on p.id=i.product_id where count_id=%L and sku='S1' and location_id=%L$q$, :'c1', :'loca'), '70.000');
select test.fails('second open count for the same warehouse is refused', format($q$select start_stock_count('%s')$q$, :'wh'), 'već postoji');
select test.fails('unknown warehouse is refused', $q$select start_stock_count(gen_random_uuid())$q$, 'ne postoji');
select test.blocked('staff cannot edit count lines directly', $q$update stock_count_items set counted=1$q$);
select test.blocked('staff cannot add count lines directly', format($q$insert into stock_count_items(count_id,product_id,location_id,expected) select %L, product_id, location_id, 0 from stock_balances limit 1$q$, :'c1'));
select test.blocked('staff cannot delete count lines directly', $q$delete from stock_count_items$q$);
select test.blocked('staff cannot close a count directly', $q$update stock_counts set status='applied'$q$);
select (select i.id from stock_count_items i join products p on p.id=i.product_id where count_id=:'c1' and sku='S1' and location_id=:'loca') as ci_s1 \gset
select (select i.id from stock_count_items i join products p on p.id=i.product_id where count_id=:'c1' and sku='LOW' and location_id=:'loca') as ci_low \gset
select (select i.id from stock_count_items i join products p on p.id=i.product_id where count_id=:'c1' and sku='TMP' and location_id=:'loca') as ci_tmp \gset
select (select id from products where sku='S2') as p_s2 \gset
select test.ok('count S1 short by 2', format($q$select set_count_item('%s', 68)$q$, :'ci_s1'));
select test.ok('count LOW over by 3', format($q$select set_count_item('%s', 8)$q$, :'ci_low'));
select test.fails('negative count is refused', format($q$select set_count_item('%s', -1)$q$, :'ci_low'), 'negativna');
select test.ok('count TMP', format($q$select set_count_item('%s', 5)$q$, :'ci_tmp'));
select test.ok('clear TMP count', format($q$select set_count_item('%s', null)$q$, :'ci_tmp'));
select test.ok('add S2 found at location A', format($q$select add_count_item('%s', '%s', '%s', 4)$q$, :'c1', :'p_s2', :'loca'));
select test.eq('added line expects 0', format($q$select expected::text from stock_count_items where count_id=%L and product_id=%L and location_id=%L$q$, :'c1', :'p_s2', :'loca'), '0.000');
select test.fails('same product and location cannot be added twice', format($q$select add_count_item('%s', '%s', '%s', 1)$q$, :'c1', :'p_s2', :'loca'), 'već na listi');
select test.fails('added line needs a quantity', format($q$select add_count_item('%s', '%s', '%s', null)$q$, :'c1', :'p_s2', :'locb'), 'količinu');
select test.ok('mag creates second warehouse', $q$insert into warehouses(code,name) values('MAG2','Drugi')$q$);
select test.ok('mag creates location in second warehouse', $q$insert into storage_locations(warehouse_id,code,loc_type) select id,'MAG2-A-01','bin' from warehouses where code='MAG2'$q$);
select test.fails('location from another warehouse is refused', format($q$select add_count_item('%s', '%s', (select id from storage_locations where code='MAG2-A-01'), 1)$q$, :'c1', :'p_s2'), 'ne pripada');
select test.fails('magacioner cannot apply a count', format($q$select apply_stock_count('%s')$q$, :'c1'), 'Administrator');
select test.ok('stock moves while counting (issue 1 S1)', format($q$select issue_goods('Test', 'popis', '[{"product_id":"%s","qty":1}]'::jsonb)$q$, (select id from products where sku='S1')));
:as_maj
select test.fails('majstor cannot enter counts', format($q$select set_count_item('%s', 1)$q$, :'ci_s1'), 'Not authorized');
select test.eq('majstor sees no counts', 'select count(*)::text from stock_counts', '0');
select test.eq('majstor sees no count lines', 'select count(*)::text from stock_count_items', '0');
:as_voz
select test.fails('vozac cannot cancel a count', format($q$select cancel_stock_count('%s')$q$, :'c1'), 'Not authorized');
:as_anon
select test.fails('anon cannot enter counts', format($q$select set_count_item('%s', 1)$q$, :'ci_s1'), 'permission denied');
select test.fails('anon cannot apply a count', format($q$select apply_stock_count('%s')$q$, :'c1'), 'permission denied');
:as_admin
select test.ok('admin applies the count', format($q$select apply_stock_count('%s')$q$, :'c1'));
select test.eq('S1 set to counted figure although stock moved meanwhile', format($q$select quantity::text from stock_balances b join products p on p.id=b.product_id where sku='S1' and location_id=%L$q$, :'loca'), '68.000');
select test.eq('LOW raised to counted', format($q$select quantity::text from stock_balances b join products p on p.id=b.product_id where sku='LOW' and location_id=%L$q$, :'loca'), '8.000');
select test.eq('S2 booked at location A', format($q$select quantity::text from stock_balances where product_id=%L and location_id=%L$q$, :'p_s2', :'loca'), '4.000');
select test.eq('uncounted TMP untouched', format($q$select quantity::text from stock_balances b join products p on p.id=b.product_id where sku='TMP' and location_id=%L$q$, :'loca'), '1.000');
select test.eq('three adjustment movements', format($q$select count(*)::text from stock_movements where doc_type='stock_count' and doc_id=%L and type='adjustment'$q$, :'c1'), '3');
select test.eq('count is applied', format('select status::text from stock_counts where id=%L', :'c1'), 'applied');
select test.fails('count cannot be applied twice', format($q$select apply_stock_count('%s')$q$, :'c1'), 'zatvoren');
select test.fails('applied count cannot be edited', format($q$select set_count_item('%s', 1)$q$, :'ci_s1'), 'zatvoren');
select test.fails('applied count cannot be cancelled', format($q$select cancel_stock_count('%s')$q$, :'c1'), 'zatvoren');
:as_mag
select start_stock_count(:'wh') as c2 \gset
select test.eq('new count possible once the old one is closed', format('select status::text from stock_counts where id=%L', :'c2'), 'open');
:as_admin
select test.fails('empty count cannot be applied', format($q$select apply_stock_count('%s')$q$, :'c2'), 'Nijedna');
:as_mag
select test.ok('magacioner cancels a count', format($q$select cancel_stock_count('%s')$q$, :'c2'));
select test.eq('cancelled count moved no stock', format($q$select count(*)::text from stock_movements where doc_id=%L$q$, :'c2'), '0');
select test.fails('cancelled count cannot be edited', format($q$select set_count_item((select id from stock_count_items where count_id=%L limit 1), 1)$q$, :'c2'), 'zatvoren');

-- stock transfer (0016). Stock here: S1 68 @A
:as_mag
select (select id from storage_locations where code='MAG2-A-01') as locc \gset
select test.ok('mag moves 10 S1 from A to B', format($q$select transfer_stock('%s','%s','%s',10,'preslaganje')$q$, :'p1', :'loca', :'locb'));
select test.eq('S1 after transfer: 58 @A, 10 @B', format($q$select (select quantity from stock_balances where product_id=%1$L and location_id=%2$L)::text||' '||(select quantity from stock_balances where product_id=%1$L and location_id=%3$L)::text$q$, :'p1', :'loca', :'locb'), '58.000 10.000');
select test.eq('transfer recorded as one movement with reason', format($q$select count(*)::text||':'||max(reason) from stock_movements where type='transfer' and product_id=%L$q$, :'p1'), '1:preslaganje');
select test.ok('mag moves S1 to another warehouse', format($q$select transfer_stock('%s','%s','%s',3)$q$, :'p1', :'locb', :'locc'));
select test.eq('S1 total unchanged by transfers', format('select sum(quantity)::text from stock_balances where product_id=%L', :'p1'), '68.000');
select test.fails('cannot move more than available', format($q$select transfer_stock('%s','%s','%s',8)$q$, :'p1', :'locb', :'loca'), 'Nema dovoljno');
select test.fails('cannot move from a location without stock', format($q$select transfer_stock('%s','%s','%s',1)$q$, :'p_s2', :'locc', :'loca'), 'Nema dovoljno');
select test.fails('same source and destination refused', format($q$select transfer_stock('%s','%s','%s',1)$q$, :'p1', :'loca', :'loca'), 'iste');
select test.fails('zero quantity refused', format($q$select transfer_stock('%s','%s','%s',0)$q$, :'p1', :'loca', :'locb'), 'veća od nule');
select test.fails('missing destination refused', format($q$select transfer_stock('%s','%s',null,1)$q$, :'p1', :'loca'), 'odredišnu');
select test.fails('unknown product refused', format($q$select transfer_stock(gen_random_uuid(),'%s','%s',1)$q$, :'loca', :'locb'), 'Proizvod ne postoji');
select test.ok('deactivate location C', format('update storage_locations set active=false where id=%L', :'locc'));
select test.fails('inactive destination refused', format($q$select transfer_stock('%s','%s','%s',1)$q$, :'p1', :'loca', :'locc'), 'nije aktivna');
select test.ok('stock can still be moved out of an inactive location', format($q$select transfer_stock('%s','%s','%s',3)$q$, :'p1', :'locc', :'loca'));
select test.ok('reactivate location C', format('update storage_locations set active=true where id=%L', :'locc'));
select test.fails('staff cannot write a transfer movement directly', format($q$insert into stock_movements(product_id,from_location,to_location,quantity,type) values(%L,%L,%L,1,'transfer')$q$, :'p1', :'loca', :'locb'));
:as_admin
select test.ok('admin moves stock', format($q$select transfer_stock('%s','%s','%s',1)$q$, :'p1', :'loca', :'locb'));
select test.eq('transfers audited', $q$select (count(*)>=4)::text from audit_logs where action='transfer' and entity='stock_movement'$q$, 'true');
:as_maj
select test.fails('majstor cannot move stock', format($q$select transfer_stock('%s','%s','%s',1)$q$, :'p1', :'loca', :'locb'), 'Not authorized');
:as_voz
select test.fails('vozac cannot move stock', format($q$select transfer_stock('%s','%s','%s',1)$q$, :'p1', :'loca', :'locb'), 'Not authorized');
:as_off
select test.fails('deactivated user cannot move stock', format($q$select transfer_stock('%s','%s','%s',1)$q$, :'p1', :'loca', :'locb'), 'Not authorized');
:as_anon
select test.fails('anon cannot move stock', format($q$select transfer_stock('%s','%s','%s',1)$q$, :'p1', :'loca', :'locb'), 'permission denied');
:as_mag
select test.eq('S1 total still 68 after all transfers', format('select sum(quantity)::text from stock_balances where product_id=%L', :'p1'), '68.000');

-- document-number prefixes (0017)
:as_mag
select test.eq('everyone reads prefixes', 'select count(*)::text from doc_prefixes', '5');
select test.fails('magacioner cannot change a prefix', $q$select set_doc_prefix('IR','IZ')$q$, 'Administrator');
select test.blocked('prefixes cannot be written directly', $q$update doc_prefixes set prefix='X'$q$);
:as_maj
select test.fails('majstor cannot change a prefix', $q$select set_doc_prefix('IR','IZ')$q$, 'Administrator');
:as_off
select test.fails('deactivated user cannot change a prefix', $q$select set_doc_prefix('IR','IZ')$q$, 'Administrator');
:as_anon
select test.fails('anon cannot change a prefix', $q$select set_doc_prefix('IR','IZ')$q$, 'permission denied');
:as_admin
select max(number) as ir_before from outgoing_transactions \gset
select test.ok('admin changes IR to iz (stored upper case)', $q$select set_doc_prefix('IR',' iz ')$q$);
select test.eq('prefix stored', $q$select prefix from doc_prefixes where code='IR'$q$, 'IZ');
select test.eq('change audited', $q$select details->>'from'||'>'||(details->>'to') from audit_logs where entity='doc_prefix' order by id desc limit 1$q$, 'IR>IZ');
select test.fails('prefix with a dash refused', $q$select set_doc_prefix('IR','I-Z')$q$, 'od 1 do 6');
select test.fails('empty prefix refused', $q$select set_doc_prefix('IR','')$q$, 'od 1 do 6');
select test.fails('too long prefix refused', $q$select set_doc_prefix('IR','ABCDEFG')$q$, 'od 1 do 6');
select test.fails('prefix of another document type refused', $q$select set_doc_prefix('IR','PR')$q$, 'druga vrsta');
select test.fails('unknown document type refused', $q$select set_doc_prefix('XX','AB')$q$, 'Nepoznata');
select test.fails('old IR prefix is refused for another type', $q$select set_doc_prefix('PR','IR')$q$, 'već postoji');
select test.ok('same prefix again is a no-op', $q$select set_doc_prefix('IR','IZ')$q$);
:as_mag
select test.ok('issue after prefix change', format($q$select issue_goods('Test','prefiks','[{"product_id":"%s","qty":1}]'::jsonb)$q$, :'p1'));
select test.eq('new issue uses IZ and continues the IR counter', $q$select number from outgoing_transactions order by created_at desc limit 1$q$,
  'IZ-'||extract(year from now())::int||'-'||lpad((split_part(:'ir_before','-',3)::int+1)::text,5,'0'));
select test.eq('old issue numbers unchanged', format($q$select count(*)::text from outgoing_transactions where number=%L$q$, :'ir_before'), '1');
:as_admin
select test.ok('IR prefix restored', $q$select set_doc_prefix('IR','IR')$q$);

-- requisition drafts and receipt confirmation (0018). r1 = majstor's, fully issued; r2 = mag's, approved
:as_maj
select test.fails('requisition cannot be inserted directly', $q$insert into requisitions(status) values('submitted')$q$);
select create_requisition('Radionica 2','normal',null,'nacrt', format('[{"product_id":"%s","qty":3}]', :'p1')::jsonb, true) as rd \gset
select test.eq('draft saved as draft', format('select status::text from requisitions where id=%L', :'rd'), 'draft');
select test.fails('same product twice refused', format($q$select update_requisition('%s','R2','normal',null,null,'[{"product_id":"%s","qty":1},{"product_id":"%s","qty":2}]'::jsonb)$q$, :'rd', :'p1', :'p1'), 'dva puta');
select test.ok('requester edits draft lines', format($q$select update_requisition('%s','Radionica 3','high',null,'izmenjeno','[{"product_id":"%s","qty":2},{"product_id":"%s","qty":1}]'::jsonb)$q$, :'rd', :'p1', :'p2'));
select test.eq('draft header and lines replaced', format($q$select department||':'||priority||':'||(select count(*) from requisition_items where requisition_id=%1$L)::text from requisitions where id=%1$L$q$, :'rd'), 'Radionica 3:high:2');
select test.fails('empty line list refused', format($q$select update_requisition('%s',null,'normal',null,null,'[]'::jsonb)$q$, :'rd'), 'Nema stavki');
:as_mag
select test.eq('staff do not see others'' drafts', format('select count(*)::text from requisitions where id=%L', :'rd'), '0');
select test.eq('staff do not see draft lines', format('select count(*)::text from requisition_items where requisition_id=%L', :'rd'), '0');
select test.fails('staff cannot approve a draft', format($q$select approve_requisition('%s','[]'::jsonb)$q$, :'rd'), 'nije na');
select test.fails('staff cannot submit someone else''s draft', format($q$select submit_requisition('%s')$q$, :'rd'), 'ne postoji');
select test.fails('staff cannot edit someone else''s draft', format($q$select update_requisition('%s',null,'normal',null,null,'[{"product_id":"%s","qty":1}]'::jsonb)$q$, :'rd', :'p1'), 'ne postoji');
:as_voz
select test.fails('vozac cannot create requisitions', format($q$select create_requisition(null,'normal',null,null,'[{"product_id":"%s","qty":1}]'::jsonb,true)$q$, :'p1'), 'Not authorized');
:as_anon
select test.fails('anon cannot submit', format($q$select submit_requisition('%s')$q$, :'rd'), 'permission denied');
select test.fails('anon cannot confirm receipt', format($q$select confirm_requisition_receipt('%s')$q$, :'r1'), 'permission denied');
:as_maj
select test.ok('requester submits draft', format($q$select submit_requisition('%s')$q$, :'rd'));
select test.eq('draft is now submitted', format('select status::text from requisitions where id=%L', :'rd'), 'submitted');
select test.fails('submitted requisition cannot be edited', format($q$select update_requisition('%s',null,'normal',null,null,'[{"product_id":"%s","qty":1}]'::jsonb)$q$, :'rd', :'p1'), 'samo nacrt');
select test.fails('cannot submit twice', format($q$select submit_requisition('%s')$q$, :'rd'), 'već poslato');
select test.fails('cannot confirm receipt before issuing', format($q$select confirm_requisition_receipt('%s')$q$, :'rd'), 'kada je roba izdata');
:as_mag
select test.eq('staff see it once submitted', format('select count(*)::text from requisitions where id=%L', :'rd'), '1');
select test.fails('staff cannot confirm someone else''s receipt', format($q$select confirm_requisition_receipt('%s')$q$, :'r1'), 'samo podnosilac');
select test.fails('approved but not issued cannot be confirmed', format($q$select confirm_requisition_receipt('%s')$q$, :'r2'), 'kada je roba izdata');
:as_maj
select test.ok('requester confirms receipt of issued requisition', format($q$select confirm_requisition_receipt('%s','sve stiglo')$q$, :'r1'));
select test.eq('receipt stored', format($q$select (received_by=%L::uuid)::text||':'||receipt_note||':'||(received_at is not null)::text from requisitions where id=%L$q$, :'maj', :'r1'), 'true:sve stiglo:true');
select test.fails('receipt cannot be confirmed twice', format($q$select confirm_requisition_receipt('%s')$q$, :'r1'), 'već potvrđen');
select test.blocked('receipt cannot be set directly', $q$update requisitions set received_at=null$q$);
select create_requisition(null,'normal',null,null, format('[{"product_id":"%s","qty":1}]', :'p1')::jsonb, true) as rd2 \gset
select test.ok('requester cancels own draft', format($q$select cancel_requisition('%s')$q$, :'rd2'));
:as_off
select test.fails('deactivated user cannot confirm receipt', format($q$select confirm_requisition_receipt('%s')$q$, :'r1'), 'Not authorized');

-- warehouse map layout (0019): A and B are in MAG1, C in MAG2
:as_mag
select test.ok('mag places A at 0,0 2x1', format($q$select set_location_layout('%s',0,0,2,1)$q$, :'loca'));
select test.eq('layout stored', format($q$select layout->>'x'||','||(layout->>'y')||','||(layout->>'w')||','||(layout->>'h') from storage_locations where id=%L$q$, :'loca'), '0,0,2,1');
select test.fails('overlap in the same warehouse refused', format($q$select set_location_layout('%s',1,0)$q$, :'locb'), 'zauzeto');
select test.ok('touching edge is allowed', format($q$select set_location_layout('%s',2,0)$q$, :'locb'));
select test.ok('same cells in another warehouse are allowed', format($q$select set_location_layout('%s',0,0)$q$, :'locc'));
select test.ok('location may be moved onto its own old cells', format($q$select set_location_layout('%s',1,0,1,1)$q$, :'loca'));
select test.fails('outside the grid refused', format($q$select set_location_layout('%s',59,0,2,1)$q$, :'locb'), 'mreže');
select test.fails('negative position refused', format($q$select set_location_layout('%s',-1,0)$q$, :'locb'), 'mreže');
select test.fails('zero size refused', format($q$select set_location_layout('%s',5,5,0,1)$q$, :'locb'), 'mreže');
select test.fails('unknown location refused', $q$select set_location_layout(gen_random_uuid(),5,5)$q$, 'ne postoji');
select test.ok('remove C from the map', format($q$select set_location_layout('%s',null,null)$q$, :'locc'));
select test.eq('C has no layout', format('select (layout is null)::text from storage_locations where id=%L', :'locc'), 'true');
select test.eq('layout changes audited', $q$select (count(*)>=4)::text from audit_logs where action='layout'$q$, 'true');
:as_maj
select test.eq('majstor reads the map', format($q$select layout->>'x' from storage_locations where id=%L$q$, :'loca'), '1');
select test.fails('majstor cannot change the map', format($q$select set_location_layout('%s',9,9)$q$, :'loca'), 'Not authorized');
:as_voz
select test.fails('vozac cannot change the map', format($q$select set_location_layout('%s',9,9)$q$, :'loca'), 'Not authorized');
:as_anon
select test.fails('anon cannot change the map', format($q$select set_location_layout('%s',9,9)$q$, :'loca'), 'permission denied');

-- racks with shelves and pallet slots (0020)
reset role;
select id as wh1 from warehouses where code='MAG1' \gset
select b.product_id as rp, b.location_id as rsrc from stock_balances b join storage_locations l on l.id=b.location_id
  where l.warehouse_id=:'wh1' and b.quantity>=2 order by b.quantity desc limit 1 \gset
:as_mag
select test.ok('mag creates rack R1 with 2 shelves x 3 slots', format($q$select set_rack('%s','r1',2,3)$q$, :'wh1'));
select id as rack from storage_locations where warehouse_id=:'wh1' and code='R1' \gset
select test.eq('rack stored as type rack', format('select loc_type from storage_locations where id=%L', :'rack'), 'rack');
select test.eq('6 active slots with shelf/slot numbers', format($q$select count(*)::text from storage_locations where parent_id=%L and active and loc_type='pallet' and shelf_no between 1 and 2 and slot_no between 1 and 3$q$, :'rack'), '6');
select test.eq('slot codes', format($q$select string_agg(code, ',' order by code) from storage_locations where parent_id=%L$q$, :'rack'), 'R1-01-01,R1-01-02,R1-01-03,R1-02-01,R1-02-02,R1-02-03');
select id as slot23 from storage_locations where code='R1-02-03' and warehouse_id=:'wh1' \gset
select test.ok('goods move onto a pallet slot', format($q$select transfer_stock('%s','%s','%s',1)$q$, :'rp', :'rsrc', :'slot23'));
select test.eq('slot holds the goods', format('select quantity::text from stock_balances where product_id=%L and location_id=%L', :'rp', :'slot23'), '1.000');
select test.fails('goods cannot be put on the rack itself', format($q$select transfer_stock('%s','%s','%s',1)$q$, :'rp', :'rsrc', :'rack'), 'paletno mesto');
select test.fails('shrinking over a full slot refused', format($q$select set_rack('%s','R1',2,2)$q$, :'wh1'), 'R1-02-03');
select test.ok('rack grows to 3 shelves', format($q$select set_rack('%s','R1',3,3)$q$, :'wh1'));
select test.eq('9 active slots', format('select count(*)::text from storage_locations where parent_id=%L and active', :'rack'), '9');
select test.ok('rack shrinks back to 2 shelves', format($q$select set_rack('%s','R1',2,3)$q$, :'wh1'));
select test.eq('empty top shelf deactivated, not deleted', format($q$select count(*) filter (where active)||'/'||count(*) from storage_locations where parent_id=%L$q$, :'rack'), '6/9');
select test.ok('regrow reactivates the same slots', format($q$select set_rack('%s','R1',3,3)$q$, :'wh1'));
select test.eq('no duplicate slots after regrow', format($q$select count(*) filter (where active)||'/'||count(*) from storage_locations where parent_id=%L$q$, :'rack'), '9/9');
select test.fails('rack code taken by a bin refused', format($q$select set_rack('%s','MAG1-A-01',1,1)$q$, :'wh1'), 'nije regal');
select test.fails('zero shelves refused', format($q$select set_rack('%s','R2',0,3)$q$, :'wh1'), 'od 1 do 20');
select test.fails('too many slots refused', format($q$select set_rack('%s','R2',1,51)$q$, :'wh1'), 'od 1 do 20');
select test.fails('empty code refused', format($q$select set_rack('%s','  ',1,1)$q$, :'wh1'), 'oznaku');
select test.fails('unknown warehouse refused', $q$select set_rack(gen_random_uuid(),'R2',1,1)$q$, 'Magacin');
select test.ok('rack can be placed on the map', format($q$select set_location_layout('%s',10,5,1,3)$q$, :'rack'));
select test.fails('location with stock cannot become a rack', format($q$update storage_locations set loc_type='rack' where id=%L$q$, :'slot23'), 'ne može postati regal');
select test.fails('non-empty rack cannot be removed', format($q$select remove_rack('%s')$q$, :'rack'), 'nije prazan');
select test.fails('remove_rack refuses a non-rack', format($q$select remove_rack('%s')$q$, :'loca'), 'ne postoji');
select test.ok('goods move back off the slot', format($q$select transfer_stock('%s','%s','%s',1)$q$, :'rp', :'slot23', :'rsrc'));
select test.ok('empty rack is removed', format($q$select remove_rack('%s')$q$, :'rack'));
select test.eq('rack and slots inactive, rack off the map', format($q$select count(*) filter (where active)||':'||bool_and(layout is null) from storage_locations where id=%L or parent_id=%L$q$, :'rack', :'rack'), '0:true');
select test.eq('rack changes audited', $q$select (count(*)>=5)::text from audit_logs where action in ('rack','rack_removed')$q$, 'true');
:as_maj
select test.fails('majstor cannot create racks', format($q$select set_rack('%s','R3',1,1)$q$, :'wh1'), 'Not authorized');
select test.fails('majstor cannot remove racks', format($q$select remove_rack('%s')$q$, :'rack'), 'Not authorized');
:as_voz
select test.fails('vozac cannot create racks', format($q$select set_rack('%s','R3',1,1)$q$, :'wh1'), 'Not authorized');
:as_off
select test.fails('deactivated user cannot create racks', format($q$select set_rack('%s','R3',1,1)$q$, :'wh1'), 'Not authorized');
:as_anon
select test.fails('anon cannot create racks', format($q$select set_rack('%s','R3',1,1)$q$, :'wh1'), 'permission denied');
select test.fails('anon cannot remove racks', format($q$select remove_rack('%s')$q$, :'rack'), 'permission denied');

-- ledger vs balances invariant
reset role;
select test.eq('INVARIANT: balances equal the ledger','select count(*)::text from (select product_id,location_id,sum(case when to_location=location_id then quantity else 0 end)-sum(case when from_location=location_id then quantity else 0 end) as q from (select m.*, l.id as location_id from stock_movements m join storage_locations l on l.id in (m.from_location,m.to_location)) x group by 1,2) led full join stock_balances b using(product_id,location_id) where coalesce(led.q,0)<>coalesce(b.quantity,0)','0');
select test.eq('INVARIANT: no negative balances','select count(*)::text from stock_balances where quantity<0','0');
select test.eq('audit log has entries','select (count(*)>10)::text from audit_logs','true');

\echo ======== RESULTS ========
select case when ok then 'PASS  ' else 'FAIL  ' end || name || coalesce('   -> '||detail,'') from test.results order by n;
select 'TOTAL ' || count(*) || '  passed ' || count(*) filter (where ok) || '  failed ' || count(*) filter (where not ok) from test.results;
