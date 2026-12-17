// D53: joint rollout of 005k-02 (order complaints) and 005k-03 (mail claim, health, seller verification). One transaction PER migration; every mismatch => rollback of that transaction.
// Default = read-only preflight. NEVER run against Production without the owner's separate approval and a fresh local backup (Free plan: no PITR).
//   node scripts/production-apply-005k-02-03.mjs <config> <ca> [--target production|sandbox] [--apply 02|03|both | --rollback 03|02|both]
// production: config keys PRINTINGBG_PRODUCTION_SUPABASE_REF / _DATABASE_URL (ref must equal the Production project); sandbox: .env.development.local (ref must start with "hyhy"). No secrets printed.
import { parseEnv } from 'node:util'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
const { Client } = createRequire(import.meta.url)('pg')
const args = process.argv.slice(2), [cfg, ca] = args, opt = n => args.includes(n) ? args[args.indexOf(n) + 1] : null
const target = opt('--target') ?? 'production', P = target === 'sandbox' ? 'SANDBOX' : 'PRODUCTION'
const env = parseEnv(readFileSync(cfg, 'utf8')), ref = env[`PRINTINGBG_${P}_SUPABASE_REF`]
if (target === 'production' ? ref !== 'gyzjiwuaczfjrkztwjzm' : !String(ref).startsWith('hyhy')) throw new Error('project ref does not match the target')
const u = new URL(env[`PRINTINGBG_${P}_DATABASE_URL`])
const c = new Client(target === 'sandbox' ? { connectionString: u.href, ssl: { rejectUnauthorized: false } } : { host: u.hostname, port: 5432, database: 'postgres', user: decodeURIComponent(u.username), password: decodeURIComponent(u.password), ssl: { rejectUnauthorized: true, ca: readFileSync(ca, 'utf8'), servername: u.hostname } })
const read = f => readFileSync(new URL('../supabase/production/' + f + '.sql', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const strip = f => read(f).replace(/^begin;\s*$/m, '').replace(/^commit;\s*$/m, '')
// Tables the migrations must NOT touch: fingerprint = count + md5 of the text of every row.
const TABLES = ['shops', 'listings', 'orders', 'profiles', 'seller_profiles', 'shop_private', 'plans', 'order_complaints', 'legal_mail_outbox', 'billing_documents', 'billing_document_emails', 'plan_notifications']
const fp = async () => { const o = {}; for (const t of TABLES) { const e = (await c.query('select to_regclass($1) r', ['public.' + t])).rows[0].r; o[t] = e ? (await c.query(`select count(*)::int n, md5(coalesce(string_agg(x::text, ',' order by x::text), '')) h from public.${t} x`)).rows[0] : null } return o }
const state = async () => (await c.query(`select to_regclass('public.order_complaints') is not null c01, to_regclass('public.order_complaint_events') is not null c02, to_regclass('public.seller_verification_cases') is not null c03,
  to_regprocedure('public.legal_mail_claim(integer,integer,integer)') is not null f03, (select count(*)::int from public.legal_rules) rules, (select count(*)::int from public.legal_rules where enabled) rules_on,
  (select count(*)::int from public.legal_rules where key in ('order_complaints','seller_confirmation')) rules_new, (select bool_or(public) from storage.buckets where id = 'order-complaint-evidence') evidence_bucket_public,
  (select count(*)::int from pg_policies where schemaname = 'storage' and tablename = 'objects' and (qual ilike '%order-complaint-evidence%' or with_check ilike '%order-complaint-evidence%')) evidence_policies`)).rows[0]
const post = {
  '02': async () => (await c.query(`select (select relrowsecurity from pg_class where oid = 'public.order_complaint_events'::regclass) rls_events, (select relrowsecurity from pg_class where oid = 'public.order_complaint_evidence'::regclass) rls_evidence,
    (select public from storage.buckets where id = 'order-complaint-evidence') bucket_public, (select file_size_limit from storage.buckets where id = 'order-complaint-evidence') bucket_limit,
    not has_table_privilege('anon', 'public.order_complaint_events', 'select') and not has_table_privilege('authenticated', 'public.order_complaint_events', 'insert') and has_table_privilege('service_role', 'public.order_complaint_events', 'select') grants_ok,
    bool_and(not has_function_privilege('anon', f, 'execute') and not has_function_privilege('authenticated', f, 'execute') and has_function_privilege('service_role', f, 'execute')) fn_ok,
    (select count(*)::int from public.legal_rules where enabled) rules_on from unnest(array['public.order_complaint_escalate(uuid,uuid,text)']::regprocedure[]) f`)).rows[0],
  '03': async () => (await c.query(`select (select relrowsecurity from pg_class where oid = 'public.seller_verification_cases'::regclass) rls_cases, (select relrowsecurity from pg_class where oid = 'public.seller_verification_events'::regclass) rls_events,
    not has_table_privilege('anon', 'public.seller_verification_cases', 'select') and not has_table_privilege('authenticated', 'public.seller_verification_cases', 'insert') and has_table_privilege('authenticated', 'public.seller_verification_cases', 'select') grants_ok,
    bool_and(not has_function_privilege('anon', f, 'execute') and not has_function_privilege('authenticated', f, 'execute') and has_function_privilege('service_role', f, 'execute')) fn_ok,
    (select count(*)::int from public.legal_rules where enabled) rules_on, (select config from public.legal_rules where key = 'seller_confirmation') cfg
    from unnest(array['public.legal_mail_claim(integer,integer,integer)', 'public.seller_verification_sweep(timestamptz,integer[],text)', 'public.seller_verification_decide(uuid,uuid,text,text,text)', 'public.legal_health_summary(timestamptz)']::regprocedure[]) f`)).rows[0],
}
const okPost = (k, a) => k === '02' ? a.rls_events && a.rls_evidence && a.bucket_public === false && a.grants_ok && a.fn_ok && a.rules_on === 0 : a.rls_cases && a.rls_events && a.grants_ok && a.fn_ok && a.rules_on === 0 && a.cfg.notice_basis === 'sent' && a.cfg.window_days === 30
const apply = opt('--apply'), rollback = opt('--rollback'); const out = { target }
await c.connect()
try {
  out.state = await state(); out.before = await fp()
  if (!apply && !rollback) { out.mode = 'preflight (read-only)'; console.log(JSON.stringify(out)); await c.end(); process.exit(0) }
  const steps = apply ? (apply === 'both' ? ['02', '03'] : [apply]) : (rollback === 'both' ? ['03', '02'] : [rollback])
  for (const k of steps) {
    const s = await state()
    if (apply) { if (!s.c01 || s.rules_on !== 0) throw new Error('preflight: 005k-01 missing or a rule is enabled'); if (k === '02' ? s.c02 : s.c03) throw new Error('migration ' + k + ' is already applied'); if (k === '03' && !s.c02) throw new Error('apply 02 first') }
    else if (k === '02' ? s.c03 : false) throw new Error('rollback 03 first')
    const before = await fp()
    await c.query('begin')
    await c.query("select set_config('printingbg.supabase_project_ref',$1,true), set_config('printingbg.allow_production','yes',true)", [ref])
    await c.query(apply ? strip(k === '02' ? '005k-02-order-complaints-system' : '005k-03-verification-mail-claim-health') : strip(k === '02' ? '005k-02-rollback' : '005k-03-rollback'))
    const after = await fp(); const touched = TABLES.filter(t => JSON.stringify(before[t]) !== JSON.stringify(after[t]))
    out[(apply ? 'apply_' : 'rollback_') + k] = { touched }
    if (touched.length) throw new Error('unexpected data change in: ' + touched.join(','))
    if (apply) { const a = await post[k](); out['post_' + k] = a; if (!okPost(k, a)) throw new Error('post-check mismatch for ' + k) }
    else { const s2 = await state(); if (s2.rules_on !== 0) throw new Error('a rule is enabled after rollback') }
    await c.query('commit'); out['committed_' + k] = true
  }
  out.stateAfter = await state()
} catch (e) { await c.query('rollback').catch(() => {}); out.error = String(e.message).slice(0, 300); process.exitCode = 1 }
await c.end(); console.log(JSON.stringify(out))
