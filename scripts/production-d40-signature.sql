-- 005J D40: structural signature (no row data). Run read-only on Production and on the restored copy; the outputs must match.
select 'tables_public' k, count(*)::text v from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in ('r','p')
union all select 'rls_enabled_public', count(*)::text from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' and c.relrowsecurity
union all select 'policies_public', count(*)::text from pg_policies where schemaname='public'
union all select 'policies_md5', md5(string_agg(tablename||'.'||policyname||'.'||cmd::text||'.'||coalesce(qual,'')||'.'||coalesce(with_check,''), ',' order by tablename,policyname)) from pg_policies where schemaname='public'
union all select 'triggers_public', count(*)::text from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and not t.tgisinternal
union all select 'triggers_md5', md5(string_agg(c.relname||'.'||t.tgname||'.'||t.tgenabled::text, ',' order by c.relname,t.tgname)) from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and not t.tgisinternal
union all select 'functions_public', count(*)::text from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public'
union all select 'functions_md5', md5(string_agg(p.oid::regprocedure::text||md5(p.prosrc), ',' order by p.oid::regprocedure::text)) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public'
union all select 'constraints_public', count(*)::text from pg_constraint co join pg_namespace n on n.oid=co.connamespace where n.nspname='public'
union all select 'constraints_md5', md5(string_agg(conrelid::regclass::text||'.'||conname||'.'||contype::text||'.'||convalidated::text, ',' order by conrelid::regclass::text,conname)) from pg_constraint co join pg_namespace n on n.oid=co.connamespace where n.nspname='public'
union all select 'indexes_public', count(*)::text from pg_indexes where schemaname='public'
union all select 'indexes_md5', md5(string_agg(indexname||indexdef, ',' order by indexname)) from pg_indexes where schemaname='public'
union all select 'grants_md5', md5(string_agg(table_name||grantee||privilege_type, ',' order by table_name,grantee,privilege_type)) from information_schema.role_table_grants where table_schema='public' and grantee in ('anon','authenticated','service_role')
union all select 'columns_md5', md5(string_agg(table_name||'.'||column_name||'.'||data_type||'.'||is_nullable, ',' order by table_name,ordinal_position)) from information_schema.columns where table_schema='public'
order by 1;
