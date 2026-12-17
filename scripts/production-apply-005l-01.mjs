// 005J: protected rollout of 005l-01 (advertising system: placements, settings, campaign states, history, visitor dedupe). ONE transaction; any mismatch => rollback of that transaction.
// Default = read-only preflight. NEVER run against Production without the owner's separate approval and a fresh local backup (Free plan: no PITR). Expand-only; prices stay unpublished and sales disabled.
//   node scripts/production-apply-005l-01.mjs <config> <ca> [--target production|sandbox] [--apply | --dry-run | --rollback]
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
const FP = { shops: '*', listings: '*', orders: '*', profiles: '*', seller_profiles: '*', plans: '*', billing_documents: '*', billing_document_lines: '*', order_complaints: '*',
  billing_checkouts: 'id, user_id, kind, state, amount, session_id, created_at', ad_campaigns: 'id, title, advertiser, shop_id, slot, image_url, image_alt, target_url, status, starts_at, ends_at', ad_daily_stats: '*' }
const fp = async () => { const o = {}; for (const [t, cols] of Object.entries(FP)) { const e = (await c.query('select to_regclass($1) r', ['public.' + t])).rows[0].r; o[t] = e ? (await c.query(`select count(*)::int n, md5(coalesce(string_agg(x::text, ',' order by x::text), '')) h from (select ${cols === '*' ? 't.*' : cols} from public.${t} t) x`)).rows[0] : null } return o }
const state = async () => {
  const r = (await c.query(`select to_regclass('public.ad_placements') is not null applied, to_regclass('public.ad_campaigns') is not null base, to_regprocedure('public.record_ad_event(uuid,text)') is not null old_event,
  (select count(*)::int from public.legal_rules where enabled) rules_on, (select config->>'notice_basis' from public.legal_rules where key = 'seller_confirmation') basis,
  0 owner_n`)).rows[0]
  if (r.applied) r.owner_n = (await c.query('select count(*)::int n from public.ad_campaigns where owner_id is not null')).rows[0].n
  return r
}
const TABLES = ['ad_placements', 'ad_settings', 'ad_campaign_events', 'ad_event_dedupe']
const FUNCS = ['public.ad_max_concurrent(text,timestamptz,timestamptz,uuid,timestamptz)', 'public.ad_availability(text,timestamptz,integer,timestamptz)', 'public.ad_campaign_submit(uuid,uuid,timestamptz)', 'public.ad_campaign_cancel(uuid,uuid,timestamptz)',
  'public.ad_campaign_review(uuid,uuid,text,text,timestamptz)', 'public.ad_campaign_checkout_prepare(uuid,uuid,timestamptz)', 'public.ad_campaign_mark_paid(uuid,text,text,timestamptz)', 'public.ad_campaign_admin_action(uuid,uuid,text,text,timestamptz)',
  'public.ad_tick(timestamptz)', 'public.record_ad_event_v2(uuid,text,text,timestamptz)']
// Post-checks: RLS on, no browser access to the new tables, service_role-only functions, NO price published, sales disabled, no owner campaign, billing hook present, old event function kept, no rule enabled, notice_basis untouched.
const post = async () => {
  const o = {}
  o.rls = (await c.query(`select bool_and(relrowsecurity) ok from pg_class where oid = any (array[${TABLES.map(t => `'public.${t}'::regclass`).join(',')}])`)).rows[0].ok
  o.table_grants = (await c.query(`select bool_and(not has_table_privilege('anon', t, 'select') and not has_table_privilege('authenticated', t, 'select') and not has_table_privilege('authenticated', t, 'insert') and has_table_privilege('service_role', t, 'select')) ok from unnest(array[${TABLES.map(t => `'public.${t}'`).join(',')}]) t`)).rows[0].ok
  o.fn_grants = (await c.query(`select bool_and(not has_function_privilege('anon', f, 'execute') and not has_function_privilege('authenticated', f, 'execute') and has_function_privilege('service_role', f, 'execute')) ok from unnest(array[${FUNCS.map(f => `'${f}'::regprocedure`).join(',')}]) f`)).rows[0].ok
  o.no_price_published = (await c.query(`select count(*)::int n from public.ad_placements where price_published`)).rows[0].n === 0
  o.tariffs = JSON.stringify((await c.query(`select key, price_per_day_cents p, min_days a, max_days b from public.ad_placements order by key`)).rows) === JSON.stringify([['catalog_banner', 99], ['catalog_listings', 29], ['home_left', 149], ['home_listings', 49], ['home_right', 149], ['home_shops', 69], ['stores_shops', 39]].map(([key, p]) => ({ key, p, a: 7, b: 30 })))
  o.invoice_guard = (await c.query(`select position('if d.source_ref ~ ''^in_'' and coalesce(' in pg_get_functiondef('public.billing_issue_document(uuid,text,jsonb)'::regprocedure)) > 0 ok`)).rows[0].ok
  o.draft_grants = (await c.query(`select not has_function_privilege('anon', 'public.billing_ad_draft(uuid)', 'execute') and not has_function_privilege('authenticated', 'public.billing_ad_draft(uuid)', 'execute') and has_function_privilege('service_role', 'public.billing_ad_draft(uuid)', 'execute') ok`)).rows[0].ok
  o.sales_disabled = (await c.query(`select not sales_enabled ok from public.ad_settings where singleton`)).rows[0].ok
  o.billing_hook = (await c.query(`select bool_or(pg_get_functiondef(oid) like '%ad_campaign_mark_paid%') ok from pg_proc where proname = 'apply_billing_event'`)).rows[0].ok
  o.kind_allowed = (await c.query(`select bool_or(pg_get_constraintdef(oid) like '%ad_campaign%') ok from pg_constraint where conrelid = 'public.billing_checkouts'::regclass and contype = 'c'`)).rows[0].ok
  o.free_activation_blocked = (await c.query(`select exists (select 1 from pg_constraint where conname = 'ad_campaigns_owner_paid') ok`)).rows[0].ok
  const s = await state(); o.rules_on = s.rules_on; o.basis = s.basis; o.owner_campaigns = s.owner_n; o.old_event = s.old_event
  o.ok = o.rls && o.table_grants && o.fn_grants && o.no_price_published && o.tariffs && o.invoice_guard && o.draft_grants && o.sales_disabled && o.billing_hook && o.kind_allowed && o.free_activation_blocked && s.rules_on === 0 && s.basis === 'sent' && s.owner_n === 0 && s.old_event
  return o
}
const apply = has('--apply') || has('--dry-run'), rollback = has('--rollback'), out = { target }
await c.connect()
try {
  out.state = await state(); out.before = await fp()
  if (!apply && !rollback) { out.mode = 'preflight (read-only)'; console.log(JSON.stringify(out)); await c.end(); process.exit(0) }
  const s = out.state
  if (apply) { if (!s.base || !s.old_event) throw new Error('preflight: the base advertising tables (005e-07) are missing'); if (s.applied) throw new Error('005l-01 is already applied'); if (s.rules_on !== 0) throw new Error('preflight: a legal rule is enabled'); if (s.owner_n !== 0) throw new Error('preflight: owner campaigns exist') }
  else if (!s.applied) throw new Error('005l-01 is not applied')
  await c.query('begin')
  await c.query("select set_config('printingbg.supabase_project_ref',$1,true), set_config('printingbg.allow_production','yes',true)", [ref])
  await c.query(strip(apply ? '005l-01-advertising-system' : '005l-01-rollback'))
  const after = await fp(), touched = Object.keys(FP).filter(t => JSON.stringify(out.before[t]) !== JSON.stringify(after[t]))
  out.touched = touched; if (touched.length) throw new Error('unexpected data change in: ' + touched.join(','))
  if (apply) { out.post = await post(); if (!out.post.ok) throw new Error('post-check mismatch') }
  else { const s2 = await state(); if (s2.applied || s2.rules_on !== 0 || !s2.old_event) throw new Error('state after rollback is wrong') }
  if (has('--dry-run')) { await c.query('rollback'); out.committed = false; out.note = 'dry run: everything checked, then rolled back' } else { await c.query('commit'); out.committed = true }
  out.stateAfter = await state()
} catch (e) { await c.query('rollback').catch(() => {}); out.error = String(e.message).slice(0, 300); process.exitCode = 1 }
await c.end(); console.log(JSON.stringify(out))
