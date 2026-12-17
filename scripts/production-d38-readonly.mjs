// 005J D38: FIXED set of read-only Production catalog queries (no arbitrary SQL, no row data): applied-migration markers, guard function identity,
// RLS flags, policies, grants, extensions, WAL/backup settings. Same config / TLS rules as production-launch-readonly.mjs.
//   node scripts/production-d38-readonly.mjs <config-file> <ca-cert> > catalog-d38.json
import { parseEnv } from 'node:util'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { createHash } from 'node:crypto'
const project = 'gyzjiwuaczfjrkztwjzm'; const [cfg, ca] = process.argv.slice(2)
const require = createRequire(import.meta.url); const { Client } = require('pg')
const env = parseEnv(readFileSync(cfg, 'utf8'))
if (env.PRINTINGBG_PRODUCTION_SUPABASE_REF !== project) throw new Error('Production project reference mismatch')
const u = new URL(env.PRINTINGBG_PRODUCTION_DATABASE_URL); const user = decodeURIComponent(u.username)
if (!/^[a-z0-9-]+[.]pooler[.]supabase[.]com$/.test(u.hostname) && u.hostname !== 'db.' + project + '.supabase.co') throw new Error('Unexpected endpoint')
const c = new Client({ host: u.hostname, port: 5432, database: 'postgres', user, password: decodeURIComponent(u.password), ssl: { rejectUnauthorized: true, servername: u.hostname, ca: readFileSync(ca, 'utf8') }, options: '-c default_transaction_read_only=on', connectionTimeoutMillis: 10000, query_timeout: 30000 })
await c.connect()
const Q = {
  identity: "select current_setting('server_version') v, current_setting('transaction_read_only') ro, to_regclass('public.billing_sandbox') is not null sandbox",
  markers: `select
    (to_regclass('public.audit_log') is not null) has_005j_audit, (to_regclass('public.seller_profiles') is not null) has_005j_seller_profiles, (to_regclass('public.commission_charges') is not null) has_005j_ledger,
    (to_regclass('public.shops_public') is not null) has_shops_public, (to_regprocedure('public.is_shop_owner(uuid)') is not null) has_is_shop_owner,
    (to_regclass('public.ad_campaigns') is not null) has_ad_campaigns, (to_regclass('public.billing_cron_runs') is not null) has_005i,
    exists(select 1 from information_schema.columns where table_schema='public' and table_name='listings' and column_name='is_featured') listings_is_featured,
    exists(select 1 from information_schema.columns where table_schema='public' and table_name='listings' and column_name='promo_rank') listings_promo_rank,
    (select count(*) from pg_namespace where nspname like 'rollback%') rollback_schemas`,
  guard_fn: "select md5(regexp_replace(pg_get_functiondef('public.guard_listing_entitlements'::regproc), '\\s+', ' ', 'g')) md5, pg_get_functiondef('public.guard_listing_entitlements'::regproc) def",
  rls: "select c.relname, c.relrowsecurity rls, c.relforcerowsecurity forced from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' order by 1",
  policies: "select schemaname, tablename, policyname, cmd, roles::text, md5(coalesce(qual,'')||'|'||coalesce(with_check,'')) shape from pg_policies where schemaname in ('public','storage') order by 1,2,3",
  grants_public: "select table_name, grantee, string_agg(privilege_type, ',' order by privilege_type) privs from information_schema.role_table_grants where table_schema='public' and grantee in ('anon','authenticated') group by 1,2 order by 1,2",
  ad_objects: "select (select count(*) from pg_policies where tablename='ad_campaigns') ad_policies, (select string_agg(privilege_type, ',') from information_schema.role_table_grants where table_name='ad_campaigns' and grantee='authenticated') ad_auth_grants, (select count(*) from pg_policies where schemaname='storage' and (coalesce(qual,'')||coalesce(with_check,'')) like '%ad-images%') ad_storage_policies",
  extensions: "select extname, extversion from pg_extension order by 1",
  settings: "select name, setting from pg_settings where name in ('wal_level','archive_mode','max_wal_senders','server_version','data_checksums','timezone') order by 1",
  archiver: "select archived_count, failed_count, last_archived_time, last_failed_time from pg_stat_archiver",
  archive_cmd: "select (setting <> '') has_archive_command, (setting like '%wal-g%') walg from pg_settings where name='archive_command'",
  db_size: "select pg_database_size(current_database()) bytes",
  migrations: "select to_regclass('supabase_migrations.schema_migrations') is not null has_history",
}
const out = {}
await c.query('begin transaction isolation level repeatable read read only')
for (const [k, q] of Object.entries(Q)) { try { out[k] = (await c.query(q)).rows } catch (e) { out[k] = { error: String(e.code ?? e.message).slice(0, 60) } } }
await c.query('rollback'); await c.end()
console.log(JSON.stringify(out))
