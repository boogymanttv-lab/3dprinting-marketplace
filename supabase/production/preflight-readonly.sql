-- For the verified Production Dashboard SQL Editor or approved psql connection.
-- Returns catalog names and aggregate counts. No definitions, secrets, or row identifiers.
begin transaction read only;
set local statement_timeout = '15s';
set local lock_timeout = '2s';

select table_schema,table_name,column_name,data_type,is_nullable
from information_schema.columns
where (table_schema='public' and table_name in
 ('profiles','shops','listings','plans','orders','order_items','credit_transactions','credit_balances',
 'request_offers','billing_checkouts','billing_events','billing_objects','billing_live_configuration',
 'order_notifications','billing_sandbox','billing_live_offers'))
or (table_schema,table_name) in (('auth','users'),('storage','objects'),('supabase_migrations','schema_migrations'))
order by 1,2,ordinal_position;

select c.relname as table_name, c.relrowsecurity as rls, c.relforcerowsecurity as force_rls,
  con.conname as constraint_name, con.contype, con.convalidated
from pg_class c join pg_namespace n on n.oid=c.relnamespace
left join pg_constraint con on con.conrelid=c.oid
where n.nspname='public' and c.relname in
 ('shops','listings','plans','orders','order_items','credit_transactions','billing_checkouts','order_notifications')
order by 1,4;

select c.relname as table_name, i.relname as index_name, ix.indisunique, ix.indisvalid,
  ix.indpred is not null as partial
from pg_index ix join pg_class c on c.oid=ix.indrelid join pg_class i on i.oid=ix.indexrelid
where c.relnamespace='public'::regnamespace and c.relname in ('shops','listings','plans','orders','order_items','credit_transactions')
order by 1,2;

select tablename,policyname,roles,cmd from pg_policies
where schemaname='public' and tablename in ('shops','listings','orders','order_items','plans','credit_transactions')
order by 1,2;

select table_name,grantee,privilege_type from information_schema.table_privileges
where table_schema='public' and grantee in ('anon','authenticated','service_role','PUBLIC')
  and table_name in ('shops','profiles','plans','listings','orders','order_items','credit_transactions')
order by 1,2,3;

select table_name,column_name,grantee,privilege_type from information_schema.column_privileges
where table_schema='public' and grantee in ('anon','authenticated','service_role','PUBLIC')
  and table_name in ('shops','listings','orders','order_items','credit_transactions')
order by 1,2,3,4;

select c.relname as table_name,t.tgname,t.tgenabled,p.proname,
  pg_get_functiondef(p.oid) ~* 'quantity|stock|inventory' as inventory_review,
  pg_get_functiondef(p.oid) ~* '(net\.http_|http_post|webhook|dblink)' as outbound_review
from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_proc p on p.oid=t.tgfoid
where not t.tgisinternal and c.relnamespace='public'::regnamespace
  and c.relname in ('shops','profiles','listings','orders','order_items','credit_transactions')
order by 1,2;

select p.proname, pg_get_function_identity_arguments(p.oid) as arguments, p.prosecdef,
  has_function_privilege('anon',p.oid,'execute') as anon_exec,
  has_function_privilege('authenticated',p.oid,'execute') as user_exec,
  has_function_privilege('service_role',p.oid,'execute') as service_exec,
  pg_get_functiondef(p.oid) ~* 'quantity|stock|inventory' as inventory_review
from pg_proc p where p.pronamespace='public'::regnamespace and p.prokind='f'
  and (p.proname ~* 'credit|order|stock|inventory|notify|billing|plan|accept_request_offer')
order by 1,2;

select (select count(*) from auth.users) as auth_users,
  (select count(*) from storage.objects) as storage_objects,
  (select count(*) from public.orders where payment_method='card') as card_orders,
  (select count(*) from public.orders where stripe_payment_intent_id is not null) as legacy_order_refs,
  (select count(*) from (select stripe_payment_intent_id from public.orders
    where stripe_payment_intent_id is not null group by 1 having count(*)>1) d) as duplicate_intent_groups,
  (select count(*) from public.listings where quantity<0) as negative_stock;
rollback;
