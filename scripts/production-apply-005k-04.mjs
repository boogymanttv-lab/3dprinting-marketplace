// D59: protected rollout of 005k-04 (Resend delivery history, notice states, unified e-mail budget, direct-mail queue). ONE transaction; any mismatch => rollback of that transaction.
// Default = read-only preflight. NEVER run against Production without the owner's separate approval and a fresh local backup (Free plan: no PITR).
//   node scripts/production-apply-005k-04.mjs <config> <ca> [--target production|sandbox] [--apply | --dry-run | --rollback]
//   --dry-run applies inside the transaction, runs every check, then ROLLS BACK (changes nothing). production: config keys PRINTINGBG_PRODUCTION_SUPABASE_REF / _DATABASE_URL; sandbox: .env.development.local ("hyhy" ref).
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
// Data the migration must not change. Tables that only GAIN columns are compared on their old columns, so a new column cannot look like a data change.
const FP = { shops: '*', listings: '*', orders: '*', profiles: '*', seller_profiles: '*', shop_private: '*', plans: '*', order_complaints: '*', billing_documents: '*', plan_notifications: '*',
  legal_mail_outbox: 'id, dedupe_key, kind, to_email, subject, state, attempts, sent_at', seller_verification_cases: 'id, shop_id, status, notified_at, deadline_at, overdue_at, reasons', seller_verification_events: 'id, case_id, action, note, created_at' }
const fp = async () => { const o = {}; for (const [t, cols] of Object.entries(FP)) { const e = (await c.query('select to_regclass($1) r', ['public.' + t])).rows[0].r; o[t] = e ? (await c.query(`select count(*)::int n, md5(coalesce(string_agg(x::text, ',' order by x::text), '')) h from (select ${cols === '*' ? 't.*' : cols} from public.${t} t) x`)).rows[0] : null } return o }
const state = async () => (await c.query(`select to_regprocedure('public.legal_mail_claim(integer,integer,integer)') is not null f03, to_regclass('public.seller_verification_cases') is not null c03, to_regclass('public.email_provider_events') is not null a04,
  to_regprocedure('public.email_event_apply(text,text,text,timestamptz,text,text)') is not null f04, (select count(*)::int from public.legal_rules where enabled) rules_on, (select config->>'notice_basis' from public.legal_rules where key = 'seller_confirmation') basis,
  (select count(*)::int from public.billing_cron_runs) cron_rows`)).rows[0]
const T04 = ['email_provider_events', 'email_budget_settings', 'email_budget_ledger', 'email_direct_queue']
const F04 = ['public.email_event_apply(text,text,text,timestamptz,text,text)', 'public.legal_mail_set_provider_id(uuid,text)', 'public.legal_mail_apply_delivery(uuid,text,timestamptz)', 'public.email_budget_reserve(text,text,integer,timestamptz,text)',
  'public.email_budget_commit(uuid,text)', 'public.email_budget_release(uuid)', 'public.email_budget_reconcile(timestamptz)', 'public.email_budget_status(timestamptz)', 'public.email_direct_enqueue(text,text,jsonb,timestamptz)', 'public.email_direct_claim(integer,timestamptz)', 'public.email_direct_finish(uuid,text,text,timestamptz)']
const KEEP = ['public.legal_mail_claim(integer,integer,integer)', 'public.seller_verification_sweep(timestamptz,integer[],text)', 'public.seller_verification_decide(uuid,uuid,text,text,text)', 'public.legal_health_summary(timestamptz)', 'public.seller_verification_status_for(text[])']
// Post-checks: RLS on, no browser-role access, service_role only, signatures the CURRENT deployment calls still exist and answer in the old shape, no rule enabled, notice_basis untouched.
const post = async () => {
  const o = {}
  o.rls = (await c.query(`select bool_and(relrowsecurity) ok from pg_class where oid = any (array[${T04.map(t => `'public.${t}'::regclass`).join(',')}])`)).rows[0].ok
  o.table_grants = (await c.query(`select bool_and(not has_table_privilege('anon', t, 'select') and not has_table_privilege('authenticated', t, 'select') and not has_table_privilege('authenticated', t, 'insert') and has_table_privilege('service_role', t, 'select')) ok from unnest(array[${T04.map(t => `'public.${t}'`).join(',')}]) t`)).rows[0].ok
  o.fn_grants = (await c.query(`select bool_and(not has_function_privilege('anon', f, 'execute') and not has_function_privilege('authenticated', f, 'execute') and has_function_privilege('service_role', f, 'execute')) ok from unnest(array[${[...F04, ...KEEP].map(f => `'${f}'::regprocedure`).join(',')}]) f`)).rows[0].ok
  const h = (await c.query(`select public.legal_health_summary() h`)).rows[0].h; o.health_old_keys = ['legal_mail', 'complaints', 'verification'].every(k => k in h); o.health_new_keys = ['delivery', 'budget', 'direct_queue'].every(k => k in h)
  const sw = (await c.query(`select public.seller_verification_sweep(now(), array[15,7,1], 'sent') r`)).rows[0].r; o.sweep_old_shape = ['changed', 'reminded', 'overdue', 'started'].every(k => k in sw)
  o.cron_task_allowed = (await c.query(`select pg_get_constraintdef(oid) d from pg_constraint where conrelid = 'public.billing_cron_runs'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%task%'`)).rows.every(r => r.d.includes('email-queue') && r.d.includes('legal-mail'))
  o.budget_defaults = (await c.query(`select daily_limit = 100 and monthly_limit = 3000 ok from public.email_budget_settings`)).rows[0].ok
  const s = await state(); o.rules_on = s.rules_on; o.basis = s.basis
  o.ok = o.rls && o.table_grants && o.fn_grants && o.health_old_keys && o.health_new_keys && o.sweep_old_shape && o.cron_task_allowed && o.budget_defaults && s.rules_on === 0 && s.basis === 'sent'
  return o
}
const apply = has('--apply') || has('--dry-run'), rollback = has('--rollback'), out = { target }
await c.connect()
try {
  out.state = await state(); out.before = await fp()
  if (!apply && !rollback) { out.mode = 'preflight (read-only)'; console.log(JSON.stringify(out)); await c.end(); process.exit(0) }
  const s = out.state
  if (apply) { if (!s.f03 || !s.c03) throw new Error('preflight: 005k-03 is not applied'); if (s.a04 || s.f04) throw new Error('005k-04 is already applied'); if (s.rules_on !== 0) throw new Error('preflight: a rule is enabled'); if (s.basis !== 'sent') throw new Error('preflight: notice_basis is not the default') }
  else if (!s.a04) throw new Error('005k-04 is not applied')
  await c.query('begin')
  await c.query("select set_config('printingbg.supabase_project_ref',$1,true), set_config('printingbg.allow_production','yes',true)", [ref])
  await c.query(strip(apply ? '005k-04-email-delivery-and-budget' : '005k-04-rollback'))
  const after = await fp(), touched = Object.keys(FP).filter(t => JSON.stringify(out.before[t]) !== JSON.stringify(after[t]))
  out.touched = touched; if (touched.length) throw new Error('unexpected data change in: ' + touched.join(','))
  if (apply) { out.post = await post(); if (!out.post.ok) throw new Error('post-check mismatch') }
  else { const s2 = await state(); if (s2.rules_on !== 0 || !s2.f03) throw new Error('state after rollback is wrong'); if (!(await c.query(`select public.legal_health_summary() h`)).rows[0].h.legal_mail) throw new Error('005k-03 health not restored') }
  if (has('--dry-run')) { await c.query('rollback'); out.committed = false; out.note = 'dry run: everything checked, then rolled back' } else { await c.query('commit'); out.committed = true }
  out.stateAfter = await state()
} catch (e) { await c.query('rollback').catch(() => {}); out.error = String(e.message).slice(0, 300); process.exitCode = 1 }
await c.end(); console.log(JSON.stringify(out))
