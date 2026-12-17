// 005J D41: applies the EXPAND migrations 005j-00..07 (never 08) to Production, ONE FILE PER TRANSACTION, with a before/after check around every file; stops at the first mismatch.
// Needs explicit owner approval and a fresh backup. Usage: node scripts/production-apply-005j-expand.mjs <config> <ca> [--apply]   (no --apply = verification only, read-only)
import { parseEnv } from 'node:util'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
const project = 'gyzjiwuaczfjrkztwjzm'; const [cfg, ca, flag] = process.argv.slice(2); const apply = flag === '--apply'
const { Client } = createRequire(import.meta.url)('pg')
const env = parseEnv(readFileSync(cfg, 'utf8')); if (env.PRINTINGBG_PRODUCTION_SUPABASE_REF !== project) throw new Error('ref')
const u = new URL(env.PRINTINGBG_PRODUCTION_DATABASE_URL)
const c = new Client({ host: u.hostname, port: 5432, database: 'postgres', user: decodeURIComponent(u.username), password: decodeURIComponent(u.password), ssl: { rejectUnauthorized: true, servername: u.hostname, ca: readFileSync(ca, 'utf8') }, connectionTimeoutMillis: 10000, query_timeout: 120000 })
const FILES = ['005j-00-foundation', '005j-01-public-access', '005j-02-owner-id-protection', '005j-03-commission-ledger', '005j-04-invoicing-flow', '005j-05-phase4', '005j-06-privacy', '005j-07-connect']
const CORE = ['profiles', 'shops', 'listings', 'orders', 'order_items', 'credit_transactions', 'credit_balances', 'plans', 'request_offers', 'billing_checkouts', 'billing_events', 'billing_objects', 'order_notifications']
await c.connect()
const log = []
async function cols() { const r = {}; for (const t of CORE) r[t] = (await c.query("select column_name from information_schema.columns where table_schema='public' and table_name=$1 order by ordinal_position", [t])).rows.map(x => x.column_name); return r }
const base = await cols()
async function snap() {
  const s = {}
  for (const t of CORE) { const list = base[t].map(x => `coalesce("${x}"::text,'~')`).join(`||'|'||`); s[t] = (await c.query(`select count(*)::int n, md5(coalesce(string_agg(${list}, ',' order by ${list}), '')) h from public."${t}"`)).rows[0] }
  s.auth_users = (await c.query('select count(*)::int n from auth.users')).rows[0].n; s.storage = (await c.query('select count(*)::int n from storage.objects')).rows[0].n
  s.oldPolicies = (await c.query("select md5(string_agg(tablename||policyname||cmd||coalesce(qual,'')||coalesce(with_check,''), ',' order by tablename,policyname)) h from pg_policies where schemaname='public' and tablename = any($1)", [CORE])).rows[0].h
  s.noRls = (await c.query("select count(*)::int n from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' and not c.relrowsecurity")).rows[0].n
  s.rulesOn = (await c.query("select to_regclass('public.legal_rules') is not null t")).rows[0].t ? (await c.query('select count(*)::int n from public.legal_rules where enabled')).rows[0].n : 0
  return s
}
const same = (a, b) => CORE.every(t => a[t].n === b[t].n && a[t].h === b[t].h) && a.auth_users === b.auth_users && a.storage === b.storage
const stamp = () => (apply ? 'applied' : 'dry')
try {
  const start = await snap(); console.log(JSON.stringify({ phase: 'start', counts: Object.fromEntries(CORE.map(t => [t, start[t].n])), auth: start.auth_users, storage: start.storage, noRls: start.noRls, rulesOn: start.rulesOn }))
  if (start.noRls !== 0) throw new Error('precondition: table without RLS')
  if ((await c.query("select to_regclass('public.audit_log') is not null a")).rows[0].a) throw new Error('already partly applied (audit_log exists)')
  if (!apply) { console.log('dry run only'); process.exit(0) }
  let prev = start
  for (const f of FILES) {
    const body = readFileSync(new URL('../supabase/production/' + f + '.sql', import.meta.url), 'utf8').replace(/^begin;\s*$/m, '').replace(/^commit;\s*$/m, '')
    await c.query('begin')
    try {
      await c.query("select set_config('printingbg.supabase_project_ref', $1, true), set_config('printingbg.allow_production','yes',true)", [project])
      await c.query(body)
      const after = await snap()
      if (!same(prev, after)) throw new Error('existing data changed')
      if (after.oldPolicies !== prev.oldPolicies && f !== '005j-01-public-access' && f !== '005j-02-owner-id-protection') throw new Error('existing policies changed')
      if (after.noRls !== 0) throw new Error('new table without RLS')
      if (after.rulesOn !== 0) throw new Error('a rule got enabled')
      await c.query('commit'); console.log(JSON.stringify({ file: f, result: stamp(), existingDataUnchanged: true, policiesChanged: after.oldPolicies !== prev.oldPolicies, noRls: after.noRls, rulesOn: after.rulesOn })); prev = after
    } catch (e) { await c.query('rollback').catch(() => {}); console.log(JSON.stringify({ file: f, result: 'STOPPED', error: String(e.message).slice(0, 200) })); process.exitCode = 1; break }
  }
} finally { await c.end() }
