// 005J D39: applies ONLY supabase/production/005i-02-protect-featured.sql to Production, in one transaction, after verifying the live guard function is the one checked in D38.
// Needs explicit owner approval. Usage: node scripts/production-apply-005i-02.mjs <config-file> <ca-cert> [--apply]   (without --apply: verification only, read-only)
import { parseEnv } from 'node:util'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { createHash } from 'node:crypto'
const project = 'gyzjiwuaczfjrkztwjzm'; const [cfg, ca, flag] = process.argv.slice(2); const apply = flag === '--apply'
const require = createRequire(import.meta.url); const { Client } = require('pg')
const env = parseEnv(readFileSync(cfg, 'utf8')); if (env.PRINTINGBG_PRODUCTION_SUPABASE_REF !== project) throw new Error('ref mismatch')
const u = new URL(env.PRINTINGBG_PRODUCTION_DATABASE_URL)
const c = new Client({ host: u.hostname, port: 5432, database: 'postgres', user: decodeURIComponent(u.username), password: decodeURIComponent(u.password), ssl: { rejectUnauthorized: true, servername: u.hostname, ca: readFileSync(ca, 'utf8') }, connectionTimeoutMillis: 10000, query_timeout: 60000 })
const EXPECTED = '5eba0f4d3159cd41d4c6667d1330ae3a' // md5 of whitespace-normalised pg_get_functiondef checked in D38
const body = readFileSync(new URL('../supabase/production/005i-02-protect-featured.sql', import.meta.url), 'utf8').replace(/^begin;\s*$/m, '').replace(/^commit;\s*$/m, '')
const md5 = s => createHash('md5').update(s).digest('hex')
await c.connect()
const out = {}
try {
  await c.query(apply ? 'begin' : 'begin read only')
  const defOf = async () => (await c.query("select pg_get_functiondef('public.guard_listing_entitlements'::regproc) d")).rows[0].d
  const norm = d => d.replace(/\s+/g, ' ')
  const before = await defOf(); const h = md5(norm(before)), h2 = md5(norm(before).replace(/ $/, ''))
  out.matchesD38 = h === EXPECTED || h2 === EXPECTED; if (!out.matchesD38) throw new Error('live function differs from D38: ' + h)
  const cnt = async () => (await c.query("select count(*)::int total, count(*) filter (where is_featured)::int featured, count(*) filter (where promo_rank > 0)::int ranked, md5(string_agg(id::text||is_featured::text||promo_rank::text||coalesce(promo_until::text,''), ',' order by id)) fp from public.listings")).rows[0]
  out.before = await cnt(); out.trigger = (await c.query("select tgenabled from pg_trigger where tgrelid='public.listings'::regclass and tgname='guard_listing_entitlements'")).rows[0]
  if (apply) {
    await c.query("select set_config('printingbg.supabase_project_ref', $1, true), set_config('printingbg.allow_production','yes',true)", [project])
    await c.query(body)
    out.after = await cnt(); out.guardNow = /is_featured/.test(await defOf())
    if (out.after.fp !== out.before.fp || !out.guardNow) throw new Error('post-check failed')
    await c.query('commit'); out.committed = true
  } else await c.query('rollback')
} catch (e) { await c.query('rollback').catch(() => {}); out.error = String(e.message).slice(0, 200); process.exitCode = 1 }
await c.end(); console.log(JSON.stringify(out))
