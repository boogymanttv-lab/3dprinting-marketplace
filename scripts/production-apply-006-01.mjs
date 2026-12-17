// 006: protected rollout of 006-01 (Manufacturing Network: request spec, private files, capabilities, matches, structured offers, production stages). ONE transaction; any mismatch => rollback of that transaction.
// Default = read-only preflight. NEVER run against Production without the owner's separate approval and a fresh local backup (Free plan: no PITR). Expand-only; the feature flag PRINTINGBG_MANUFACTURING stays off until separately approved.
//   node scripts/production-apply-006-01.mjs <config> <ca> [--target production|sandbox] [--apply | --dry-run | --rollback]
//   --dry-run applies inside the transaction, runs every check, then ROLLS BACK (changes nothing).
import { parseEnv } from 'node:util'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
const { Client } = createRequire(import.meta.url)('pg')
const args = process.argv.slice(2), [cfg, ca] = args, opt = n => args.includes(n) ? args[args.indexOf(n) + 1] : null, has = n => args.includes(n)
const target = opt('--target') ?? 'production', P = target === 'sandbox' ? 'SANDBOX' : 'PRODUCTION'
const env = parseEnv(readFileSync(cfg, 'utf8')), ref = env[`PRINTINGBG_${P}_SUPABASE_REF`]
if (target === 'production' ? ref !== 'gyzjiwuaczfjrkztwjzm' : !String(ref).startsWith('hyhy')) throw new Error('project ref does not match the target')
const u = new URL(env[`PRINTINGBG_${P}_DATABASE_URL`])
const c = new Client(target === 'sandbox' ? { connectionString: u.href, ssl: { rejectUnauthorized: false } } : { host: u.hostname, port: 5432, database: 'postgres', user: decodeURIComponent(u.username), password: decodeURIComponent(u.password), ssl: { ca: readFileSync(ca, 'utf8') } })
const read = f => readFileSync(new URL('../supabase/production/' + f + '.sql', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const strip = f => read(f).replace(/^begin;\s*$/m, '').replace(/^commit;\s*$/m, '')
// Data the migration must not change. Tables that only GAIN columns are compared on their old columns.
const FP = { shops: '*', listings: '*', orders: '*', profiles: '*', plans: '*', billing_documents: '*', billing_document_lines: '*', order_complaints: '*', ad_campaigns: 'id, title, status, starts_at, ends_at',
  requests: 'id, buyer_id, title, description, status, budget_min, budget_max, city, deadline, quantity, offer_count, accepted_offer_id, created_at',
  request_offers: 'id, request_id, shop_id, price, eta_days, message, status, listing_id, created_at' }
const fp = async () => { const o = {}; for (const [t, cols] of Object.entries(FP)) { const e = (await c.query('select to_regclass($1) r', ['public.' + t])).rows[0].r; o[t] = e ? (await c.query(`select count(*)::int n, md5(coalesce(string_agg(x::text, '|' order by x::text), '')) h from (select ${cols} from public.${t}) x`)).rows[0] : null } return o }
const TABLES = ['shop_capabilities', 'request_ops', 'request_files', 'request_matches', 'request_offer_revisions', 'request_offer_comments', 'custom_orders', 'custom_order_events', 'production_photos']
const FUNCS = ['public.request_file_register(uuid,uuid,text,text,text,integer,text)', 'public.request_offer_submit(uuid,uuid,numeric,integer,jsonb,numeric,integer,text,integer)', 'public.request_offer_comment_add(uuid,uuid,text)',
  'public.custom_order_open(uuid,uuid)', 'public.custom_order_set_stage(uuid,uuid,text,text)', 'public.production_photo_add(uuid,uuid,bigint,text,text,integer)', 'public.manufacturing_tick(timestamptz)']
const state = async () => (await c.query(`select to_regclass('public.shop_capabilities') is not null applied, to_regclass('public.requests') is not null base, (select count(*)::int from public.requests) requests,
  (select count(*)::int from public.request_offers) offers, (select count(*)::int from public.legal_rules where enabled) rules_on, (select config->>'notice_basis' from public.legal_rules where key = 'seller_confirmation') basis`)).rows[0]
// Post-checks: RLS on, nothing readable/writable by browser roles except the documented reads, service_role-only functions, buckets private, old data identical, every request has its ops row, no rule enabled, notice_basis untouched.
const post = async () => {
  const o = {}
  o.rls = (await c.query(`select bool_and(relrowsecurity) ok from pg_class where oid = any (array[${TABLES.map(t => `'public.${t}'::regclass`).join(',')}])`)).rows[0].ok
  o.table_grants = (await c.query(`select bool_and(not has_table_privilege('anon', t, 'insert') and not has_table_privilege('authenticated', t, 'insert') and not has_table_privilege('authenticated', t, 'update') and not has_table_privilege('authenticated', t, 'delete') and has_table_privilege('service_role', t, 'select')) ok from unnest(array[${TABLES.map(t => `'public.${t}'`).join(',')}]) t`)).rows[0].ok
  o.private_tables = (await c.query(`select not has_table_privilege('anon', 'public.request_files', 'select') and not has_table_privilege('authenticated', 'public.request_files', 'select') and not has_table_privilege('authenticated', 'public.production_photos', 'select') ok`)).rows[0].ok
  o.fn_grants = (await c.query(`select bool_and(not has_function_privilege('anon', f, 'execute') and not has_function_privilege('authenticated', f, 'execute') and has_function_privilege('service_role', f, 'execute')) ok from unnest(array[${FUNCS.map(f => `'${f}'::regprocedure`).join(',')}]) f`)).rows[0].ok
  o.buckets_private = (await c.query(`select count(*)::int n, bool_and(not public) p from storage.buckets where id in ('request-files', 'production-photos')`)).rows[0]
  o.ops_backfill = (await c.query(`select not exists (select 1 from public.requests r where not exists (select 1 from public.request_ops o where o.request_id = r.id)) ok`)).rows[0].ok
  o.total_check = (await c.query(`select exists (select 1 from pg_constraint where conname = 'request_offers_total_check') ok`)).rows[0].ok
  o.accept_expiry = (await c.query(`select position('Офертата е изтекла' in pg_get_functiondef('public.accept_request_offer(uuid)'::regprocedure)) > 0 ok`)).rows[0].ok
  o.cron_task = (await c.query(`select bool_or(pg_get_constraintdef(oid) like '%manufacturing%') ok from pg_constraint where conrelid = 'public.billing_cron_runs'::regclass and contype = 'c'`)).rows[0].ok
  const s = await state(); o.rules_on = s.rules_on; o.basis = s.basis
  o.ok = o.rls && o.table_grants && o.private_tables && o.fn_grants && o.buckets_private.n === 2 && o.buckets_private.p && o.ops_backfill && o.total_check && o.accept_expiry && o.cron_task && s.rules_on === 0 && s.basis === 'sent'
  return o
}
const apply = has('--apply') || has('--dry-run'), rollback = has('--rollback'), out = { target }
await c.connect()
try {
  out.state = await state(); out.before = await fp()
  if (!apply && !rollback) { out.mode = 'preflight (read-only)'; console.log(JSON.stringify(out)); await c.end(); process.exit(0) }
  const s = out.state
  if (apply) { if (!s.base) throw new Error('preflight: requests is missing'); if (s.applied) throw new Error('006-01 is already applied'); if (s.rules_on !== 0) throw new Error('preflight: a legal rule is enabled') }
  else if (!s.applied) throw new Error('006-01 is not applied')
  await c.query('begin')
  await c.query("select set_config('printingbg.supabase_project_ref',$1,true), set_config('printingbg.allow_production','yes',true)", [ref])
  await c.query(strip(apply ? '006-01-manufacturing-network' : '006-01-rollback'))
  const after = await fp(), touched = Object.keys(FP).filter(t => JSON.stringify(out.before[t]) !== JSON.stringify(after[t]))
  out.touched = touched; if (touched.length) throw new Error('unexpected data change in: ' + touched.join(','))
  if (apply) { out.post = await post(); if (!out.post.ok) throw new Error('post-check mismatch') }
  else { const s2 = await state(); if (s2.applied || s2.rules_on !== 0) throw new Error('state after rollback is wrong') }
  if (has('--dry-run')) { await c.query('rollback'); out.committed = false; out.note = 'dry run: everything checked, then rolled back' } else { await c.query('commit'); out.committed = true }
  out.stateAfter = await state()
} catch (e) { await c.query('rollback').catch(() => {}); out.error = String(e.message).slice(0, 300); process.exitCode = 1 }
await c.end(); console.log(JSON.stringify(out))
