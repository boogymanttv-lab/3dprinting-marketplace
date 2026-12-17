// 005J D45: applies ONLY 005j-08 (contract) to Production in one transaction, with before/after checks; on any mismatch the transaction is rolled back.
// A separate post-commit probe runs inside always-rolled-back transactions; if it fails, run 005j-08-rollback.sql (flag --rollback does that).
// Usage: node scripts/production-apply-005j-08.mjs <config> <ca> [--apply|--rollback]
import { parseEnv } from 'node:util'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
const project = 'gyzjiwuaczfjrkztwjzm'; const [cfg, ca, flag] = process.argv.slice(2)
const { Client } = createRequire(import.meta.url)('pg')
const env = parseEnv(readFileSync(cfg, 'utf8')); if (env.PRINTINGBG_PRODUCTION_SUPABASE_REF !== project) throw new Error('ref')
const u = new URL(env.PRINTINGBG_PRODUCTION_DATABASE_URL)
const c = new Client({ host: u.hostname, port: 5432, database: 'postgres', user: decodeURIComponent(u.username), password: decodeURIComponent(u.password), ssl: { rejectUnauthorized: true, servername: u.hostname, ca: readFileSync(ca, 'utf8') }, connectionTimeoutMillis: 10000, query_timeout: 120000 })
const file = f => readFileSync(new URL('../supabase/production/' + f + '.sql', import.meta.url), 'utf8').replace(/^begin;\s*$/m, '').replace(/^commit;\s*$/m, '')
await c.connect()
const state = async () => (await c.query(`select has_table_privilege('anon','public.shops','select') anon_table, has_table_privilege('authenticated','public.shops','select') auth_table,
  has_column_privilege('anon','public.shops','owner_id','select') anon_owner, has_column_privilege('authenticated','public.shops','owner_id','select') auth_owner,
  has_column_privilege('authenticated','public.shops','plan_id','select') auth_plan, has_column_privilege('authenticated','public.shops','stripe_customer_id','select') auth_stripe,
  has_column_privilege('anon','public.shops','vat_number','select') anon_vat, has_column_privilege('anon','public.shops','name','select') anon_name, has_column_privilege('anon','public.shops','slug','select') anon_slug,
  has_column_privilege('authenticated','public.shops','name','select') auth_name, has_table_privilege('service_role','public.shops','select') service_select,
  has_column_privilege('authenticated','public.shops','description','update') auth_update_desc,
  (select md5(string_agg(s::text, ',' order by id)) from public.shops s) shops_hash, (select count(*)::int from public.shops) shops_n, (select count(*)::int from public.listings) listings_n`)).rows[0]
const out = {}
try {
  if (flag === '--rollback') { await c.query('begin'); await c.query(file('005j-08-rollback')); await c.query('commit'); console.log(JSON.stringify({ rolledBack: true, state: await state() })); process.exit(0) }
  out.before = await state()
  if (flag !== '--apply') { console.log(JSON.stringify(out)); process.exit(0) }
  await c.query('begin')
  await c.query("select set_config('printingbg.supabase_project_ref',$1,true), set_config('printingbg.allow_production','yes',true)", [project])
  await c.query(file('005j-08-contract-shops-columns'))
  out.after = await state(); const a = out.after
  const ok = !a.anon_table && !a.auth_table && !a.anon_owner && !a.auth_owner && !a.auth_plan && !a.auth_stripe && !a.anon_vat && a.anon_name && a.anon_slug && a.auth_name && a.service_select && a.auth_update_desc
    && a.shops_hash === out.before.shops_hash && a.shops_n === out.before.shops_n && a.listings_n === out.before.listings_n
  if (!ok) throw new Error('post-check mismatch: ' + JSON.stringify(a))
  await c.query('commit'); out.committed = true
} catch (e) { await c.query('rollback').catch(() => {}); out.error = String(e.message).slice(0, 400); process.exitCode = 1 }
await c.end(); console.log(JSON.stringify(out))
