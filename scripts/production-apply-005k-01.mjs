// D50: preflight (default) and controlled apply (--apply) of 005k-01 on Production in ONE transaction; any mismatch => rollback. No secrets printed.
// Usage: node scripts/production-apply-005k-01.mjs <config> <ca> [--apply|--rollback]
import { parseEnv } from 'node:util'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
const project = 'gyzjiwuaczfjrkztwjzm'; const [cfg, ca, flag] = process.argv.slice(2)
const { Client } = createRequire(import.meta.url)('pg')
const env = parseEnv(readFileSync(cfg, 'utf8')); if (env.PRINTINGBG_PRODUCTION_SUPABASE_REF !== project) throw new Error('ref')
const u = new URL(env.PRINTINGBG_PRODUCTION_DATABASE_URL)
const c = new Client({ host: u.hostname, port: 5432, database: 'postgres', user: decodeURIComponent(u.username), password: decodeURIComponent(u.password), ssl: { rejectUnauthorized: true, ca: readFileSync(ca, 'utf8'), servername: u.hostname } })
const read = f => readFileSync(new URL('../supabase/production/' + f, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const sql = f => read(f + '.sql').replace(/^begin;\s*$/m, '').replace(/^commit;\s*$/m, '')
const FUN = ['plan_transition_preview', 'plan_transition_apply', 'plan_transition_reactivate', 'billing_enforce_shop_limit']
const bodyOf = (text, n) => { const p = text.split(/(?=create or replace function )/).find(x => x.startsWith('create or replace function public.' + n + '(')); const m = /\$\$([\s\S]*?)\$\$;/.exec(p); return m[1].trim() }
const src = { }; for (const f of ['005g-02-listing-states-and-limits.sql', '005h-01-subscription-lifecycle.sql']) { const t = read(f); for (const n of FUN) if (t.includes('function public.' + n + '(')) src[n] = bodyOf(t, n) }
const nw = read('005k-01-d49-business-decisions.sql'), expectedNew = Object.fromEntries(FUN.map(n => [n, bodyOf(nw, n)]))
const TABLES = ['shops', 'listings', 'orders', 'order_items', 'profiles', 'credit_transactions', 'billing_checkouts', 'billing_events', 'billing_objects', 'commission_charges', 'financial_documents', 'plan_transition', 'plan_transition_choices', 'legal_rules', 'seller_complaints']
const live = async () => (await c.query(`select p.proname n, p.prosrc s from pg_proc p join pg_namespace ns on ns.oid=p.pronamespace where ns.nspname='public' and p.proname = any($1)`, [FUN])).rows
const hashes = async () => { const o = {}; for (const t of TABLES) { const e = (await c.query('select to_regclass($1) r', ['public.' + t])).rows[0].r; o[t] = e ? (await c.query(`select count(*)::int n, md5(coalesce(string_agg(x::text, ',' order by x::text), '')) h from public.${t} x`)).rows[0] : null } return o }
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
await c.connect(); const out = {}
try {
  const lv = await live(); out.functions = FUN.map(n => { const r = lv.filter(x => x.n === n); return { n, count: r.length, equalsOriginal: r.length === 1 && r[0].s.replace(/\r\n/g, '\n').trim() === src[n], equalsNew: r.length === 1 && r[0].s.replace(/\r\n/g, '\n').trim() === expectedNew[n] } })
  out.deps = (await c.query(`select to_regclass('public.legal_rules') is not null legal_rules, to_regclass('public.orders') is not null orders, to_regprocedure('public.audit_record(uuid,text,text,text,text,text,jsonb)') is not null audit_record, to_regprocedure('public.is_shop_owner(uuid)') is not null is_shop_owner, to_regclass('public.order_complaints') is not null complaints_exists,
    (select count(*)::int from public.legal_rules) rules, (select count(*)::int from public.legal_rules where enabled) rules_enabled, (select config->>'min_notice_days' from public.legal_rules where key='terms_notice') notice,
    (select started_at is not null from public.plan_transition where singleton) grace_started, (select phase from (select public.plan_transition_phase() phase) z) phase`)).rows[0]
  // lifecycle impact: shops whose ACTIVE non-request listings exceed their current cap (only these could be touched by billing_enforce_shop_limit / transition apply)
  out.overCap = (await c.query(`select count(*)::int shops_over_cap from (select s.id, (select c.cap_value from public.shop_current_cap(s.id) c) cap, (select count(*) from public.listings l where l.shop_id=s.id and l.is_active and not l.is_request_order) active from public.shops s) z where cap is not null and active > cap`)).rows[0]
  out.futureOverCap = (await c.query(`select count(*)::int shops_over_future_cap from (select s.id, (select c.cap_value from public.shop_future_cap(s.id) c) cap, (select count(*) from public.listings l where l.shop_id=s.id and l.is_active and not l.is_request_order) active from public.shops s) z where cap is not null and active > cap`)).rows[0]
  out.callers = (await c.query(`select count(*)::int cron_jobs from cron.job where command ilike '%plan_transition%' or command ilike '%billing_enforce%'`).catch(() => ({ rows: [{ cron_jobs: 'n/a' }] }))).rows[0]
  out.before = await hashes()
  if (flag !== '--apply') { console.log(JSON.stringify(out)); await c.end(); process.exit(0) }
  if (!out.functions.every(f => f.equalsOriginal) || out.deps.complaints_exists || out.deps.rules_enabled !== 0 || out.deps.grace_started) throw new Error('preflight mismatch')
  await c.query('begin')
  await c.query("select set_config('printingbg.supabase_project_ref',$1,true), set_config('printingbg.allow_production','yes',true)", [project])
  await c.query(sql('005k-01-d49-business-decisions'))
  const lv2 = await live(); out.afterFunctions = FUN.map(n => ({ n, equalsNew: lv2.filter(x => x.n === n).length === 1 && lv2.find(x => x.n === n).s.replace(/\r\n/g, '\n').trim() === expectedNew[n] }))
  out.afterCheck = (await c.query(`select (select relrowsecurity from pg_class where oid='public.order_complaints'::regclass) rls,
    (select count(*)::int from public.legal_rules where enabled) rules_enabled, (select count(*)::int from public.legal_rules) rules,
    (select config->>'min_notice_days' from public.legal_rules where key='terms_notice') notice, (select config->>'window_days' from public.legal_rules where key='seller_confirmation') window_days,
    (select config from public.legal_rules where key='order_complaints') oc,
    (select count(*)::int from public.order_complaints) complaints,
    (select started_at is not null from public.plan_transition where singleton) grace_started,
    bool_and(not has_function_privilege('anon', f, 'execute') and not has_function_privilege('authenticated', f, 'execute') and has_function_privilege('service_role', f, 'execute')) fn_grants_ok,
    (select not has_table_privilege('anon','public.order_complaints','select') and has_table_privilege('authenticated','public.order_complaints','select') and not has_table_privilege('authenticated','public.order_complaints','insert') and not has_table_privilege('authenticated','public.order_complaints','update') and not has_table_privilege('authenticated','public.order_complaints','delete')) table_grants_ok,
    (select count(*)::int from pg_policies where tablename='order_complaints') policies
    from unnest(array['public.order_complaint_submit(uuid,uuid,text,text)','public.order_complaint_respond(uuid,uuid,text)','public.order_complaints_sweep(timestamptz)']::regprocedure[]) f`)).rows[0]
  out.after = await hashes()
  const ch = {}; for (const t of TABLES) { if (t === 'legal_rules') continue; ch[t] = same(out.before[t], out.after[t]) }
  const lrBefore = out.before.legal_rules.n, a = out.afterCheck
  const ok = out.afterFunctions.every(f => f.equalsNew) && Object.values(ch).every(Boolean) && a.rls && a.rules_enabled === 0 && a.notice === '30' && a.window_days === '30' && a.oc.reminder_hours === 48 && a.oc.escalation_hours === 72
    && a.complaints === 0 && !a.grace_started && a.fn_grants_ok && a.table_grants_ok && a.policies === 1 && a.rules === lrBefore + 2
  out.unchanged = ch
  if (!ok) throw new Error('post-check mismatch')
  await c.query('commit'); out.committed = true
} catch (e) { await c.query('rollback').catch(() => {}); out.error = String(e.message).slice(0, 300); process.exitCode = 1 }
await c.end(); console.log(JSON.stringify(out))
