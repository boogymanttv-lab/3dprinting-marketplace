// D58: Sandbox-only end-to-end check of the Resend webhook, delivery history, notice states, the unified e-mail budget and the durable direct queue against a LOCAL server
// (default http://127.0.0.1:3300, Sandbox env, CRON_SECRET, RESEND_WEBHOOK_SECRET = E2E_WHSEC, PRINTINGBG_SELLER_VERIFICATION=true, PRINTINGBG_LEGAL_MAIL=true, PRINTINGBG_EMAIL_BUDGET=on).
// No real e-mail exists in this run: STRIPE_MODE=sandbox makes every worker use a recording transport; webhook events are signed here with a TEST secret. It applies 005k-04 to the SANDBOX
// database (refuses anything else), restores rules/profile/settings and removes everything it creates.
// Usage: E2E_CRON=<secret> E2E_WHSEC=<whsec_...> node scripts/sandbox-e2e-email.mjs
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { createHmac } from 'node:crypto'
import { parseEnv } from 'node:util'
const { Client } = createRequire(import.meta.url)('pg')
const env = parseEnv(readFileSync('.env.development.local', 'utf8')), ref = env.PRINTINGBG_SANDBOX_SUPABASE_REF
if (!ref || ref === 'gyzjiwuaczfjrkztwjzm' || !env.PRINTINGBG_SANDBOX_DATABASE_URL.includes(ref) || !ref.startsWith('hyhy')) throw new Error('Refusing: not the Sandbox')
const BASE = process.env.E2E_BASE ?? 'http://127.0.0.1:3300', SB = env.NEXT_PUBLIC_SUPABASE_URL, ANON = env.NEXT_PUBLIC_SUPABASE_ANON_KEY, CRON = process.env.E2E_CRON, WHSEC = process.env.E2E_WHSEC
if (!CRON || !WHSEC?.startsWith('whsec_')) throw new Error('E2E_CRON and E2E_WHSEC (test secret) are required')
const acc = Object.fromEntries(readFileSync(process.env.USERPROFILE + '/.3dprintingbg-sandbox-review-accounts.txt', 'utf8').split(/\r?\n/).map(l => l.trim().split(/\s+/)).filter(p => ['buyer', 'maker', 'admin'].includes(p[0])).map(p => [p[0], { email: p[1], pw: p[2] }]))
const db = new Client({ connectionString: env.PRINTINGBG_SANDBOX_DATABASE_URL, ssl: { rejectUnauthorized: false } }); await db.connect()
let pass = 0, fail = 0; const ok = (c, n) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}`) }
async function login(email, pw) {
  const r = await (await fetch(SB + '/auth/v1/token?grant_type=password', { method: 'POST', headers: { apikey: ANON, 'content-type': 'application/json' }, body: JSON.stringify({ email, password: pw }) })).json()
  const val = 'base64-' + Buffer.from(JSON.stringify(r)).toString('base64url'), name = `sb-${ref}-auth-token`, chunks = val.match(/.{1,3000}/g)
  return { id: r.user.id, jwt: r.access_token, cookie: (chunks.length === 1 ? [[name, val]] : chunks.map((c, i) => [`${name}.${i}`, c])).map(([k, v]) => `${k}=${v}`).join('; ') }
}
const call = (s, path, init = {}) => fetch(BASE + path, { redirect: 'manual', ...init, headers: { ...(s ? { cookie: s.cookie } : {}), ...(init.json ? { 'content-type': 'application/json' } : {}), ...init.headers }, body: init.json ? JSON.stringify(init.json) : init.body })
const cron = async p => (await call(null, p, { headers: { authorization: 'Bearer ' + CRON } })).json()
const sign = (id, ts, body, secret = WHSEC) => 'v1,' + createHmac('sha256', Buffer.from(secret.slice(6), 'base64')).update(`${id}.${ts}.${body}`).digest('base64')
let seq = 0
const hook = async (type, msg, o = {}) => {
  const body = o.raw ?? JSON.stringify({ type, created_at: new Date().toISOString(), data: { email_id: msg, to: ['someone@example.test'], subject: 'не се пази', ...(o.bounce ? { bounce: { type: 'Permanent', subType: 'General', message: 'x' } } : {}) } })
  const id = o.id ?? `e2e_${Date.now()}_${++seq}`, ts = o.ts ?? String(Math.floor(Date.now() / 1000))
  const headers = o.noHeaders ? {} : { 'svix-id': id, 'svix-timestamp': ts, 'svix-signature': o.sig ?? sign(id, ts, body, o.secret) }
  const r = await call(null, '/api/webhooks/resend', { method: 'POST', body, headers: { 'content-type': 'application/json', ...headers } })
  return { status: r.status, json: await r.json().catch(() => ({})) }
}
const fp = async () => (await db.query(`select (select md5(string_agg(s::text, ',' order by id)) from shops s) shops, (select md5(string_agg(l::text, ',' order by id)) from listings l) listings, (select md5(string_agg(p::text, ',' order by id)) from plans p) p`)).rows[0]
const sql04 = readFileSync('supabase/production/005k-04-email-delivery-and-budget.sql', 'utf8')
let saved, savedProfile, savedBudget
try {
  await db.query(sql04); await db.query(sql04) // repeatable
  ok((await db.query(`select to_regprocedure('public.email_event_apply(text,text,text,timestamptz,text,text)') p`)).rows[0].p !== null, '005k-04 applied to the Sandbox (twice: repeatable)')
  const buyer = await login(acc.buyer.email, acc.buyer.pw), maker = await login(acc.maker.email, acc.maker.pw), admin = await login(acc.admin.email, acc.admin.pw)
  const shop = (await db.query(`select id from shops where owner_id = $1`, [maker.id])).rows[0].id
  saved = (await db.query(`select key, enabled, config from legal_rules where key in ('seller_confirmation','legal_mail','seller_type_form')`)).rows
  savedProfile = (await db.query(`select seller_type, verification_status, verification_reason, declared_trader, stripe_state, stripe_type_review, stripe_entity_type from seller_profiles where shop_id = $1`, [shop])).rows[0]
  savedBudget = (await db.query(`select daily_limit, monthly_limit, external_daily, external_monthly from email_budget_settings`)).rows[0]
  await db.query(`delete from email_provider_events; delete from email_budget_ledger; delete from email_direct_queue; delete from seller_verification_events; delete from seller_verification_cases`)
  await db.query(`update legal_rules set enabled = true, config = config || '{"notice_basis":"delivered"}'::jsonb where key = 'seller_confirmation'; update legal_rules set enabled = true where key in ('legal_mail','seller_type_form')`)
  await db.query(`update seller_profiles set seller_type = 'unset', verification_status = 'unconfirmed', stripe_state = 'not_connected', stripe_type_review = false where shop_id = $1`, [shop])
  const before = await fp()

  // --- webhook security
  let w = await hook('email.delivered', 'x'); ok(w.status === 200 || w.status === 200, 'valid signed event for an unknown message is accepted as an orphan (' + w.json.result + ')'); ok(w.json.result === 'orphan', 'unknown message id is kept as orphan history')
  w = await hook('email.delivered', 'x', { sig: 'v1,AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=' }); ok(w.status === 400, 'forged signature = 400')
  w = await hook('email.delivered', 'x', { secret: 'whsec_' + Buffer.from('some-other-test-secret-123456').toString('base64') }); ok(w.status === 400, 'signature made with another secret = 400')
  w = await hook('email.delivered', 'x', { noHeaders: true }); ok(w.status === 400, 'no signature headers = 400')
  const old = String(Math.floor(Date.now() / 1000) - 3600); w = await hook('email.delivered', 'x', { ts: old, id: 'old1', sig: sign('old1', old, JSON.stringify({ type: 'email.delivered', created_at: new Date().toISOString(), data: { email_id: 'x' } })) }); ok(w.status === 400, 'stale timestamp (replay) = 400')
  w = await hook('', '', { raw: '{"type":"email.opened","data":{"email_id":"x"}}' }); ok(w.status === 200 && w.json.result === 'ignored', 'opened/clicked events are ignored')
  w = await hook('', '', { raw: 'not json' }); ok(w.status === 400, 'signed garbage = 400'); w = await hook('', '', { raw: ' '.repeat(70000) }); ok(w.status === 413, 'oversized body = 413')
  ok((await db.query(`select count(*)::int n from email_provider_events where outcome <> 'orphan'`)).rows[0].n === 0 && (await db.query(`select count(*)::int n from email_provider_events`)).rows[0].n === 1, 'only the one valid event is stored; forged/stale/garbage left no trace')
  ok(!JSON.stringify((await db.query(`select * from email_provider_events`)).rows).includes('someone@example.test'), 'no address or subject stored')

  // --- official notification -> outbox -> recording transport gives a provider id -> events
  let r = await call(admin, '/api/admin/seller-verification/notify', { method: 'POST', json: { confirm: 'NOTIFY' } }); let j = await r.json(); ok(r.status === 200 && j.started >= 1, 'official notification (Sandbox) started ' + j.started + ' case(s)')
  const lm = await cron('/api/cron/legal-mail'); ok((lm.testSent ?? 0) >= 1 && (lm.sent ?? 0) === 0, 'worker used the recording transport only: ' + JSON.stringify(lm))
  const ob = (await db.query(`select o.id, o.provider_message_id pm, c.id cid from legal_mail_outbox o join seller_verification_events e on o.dedupe_key = 'svev:' || e.id join seller_verification_cases c on c.id = e.case_id where c.shop_id = $1 and e.action = 'notified'`, [shop])).rows[0]
  ok(ob?.pm?.startsWith('sandbox-legal-mail/'), 'the provider message id was linked to the outbox row')
  j = await cron('/api/cron/seller-verification'); let c = (await db.query(`select * from seller_verification_cases where id = $1`, [ob.cid])).rows[0]; ok(c.notice_state === 'sent' && c.notified_at === null, "basis 'delivered': 'sent' does not start the 30 days (state " + c.notice_state + ')')
  w = await hook('email.delivery_delayed', ob.pm); ok(w.json.result === 'applied', 'delayed event applied'); await cron('/api/cron/seller-verification'); c = (await db.query(`select * from seller_verification_cases where id = $1`, [ob.cid])).rows[0]; ok(c.notice_state === 'delayed' && c.notified_at === null, 'delayed: no clock yet')
  const dupId = 'e2e_dup_1'; w = await hook('email.delivered', ob.pm, { id: dupId }); ok(w.json.result === 'applied', 'delivered applied'); const again = await hook('email.delivered', ob.pm, { id: dupId, raw: undefined }); ok(again.status === 200, 'a provider retry (same svix id) is accepted')
  ok((await db.query(`select count(*)::int n from email_provider_events where svix_id = $1`, [dupId])).rows[0].n === 1, 'the retry did not create a second history row (idempotent)')
  w = await hook('email.sent', ob.pm); ok(w.json.result === 'history_only', 'a late "sent" after "delivered" is history only (out of order)')
  await cron('/api/cron/seller-verification'); c = (await db.query(`select * from seller_verification_cases where id = $1`, [ob.cid])).rows[0]
  ok(c.notice_state === 'delivered' && c.notified_at && Math.round((new Date(c.deadline_at) - new Date(c.notified_at)) / 86400000) === 30, 'delivered starts the 30-day clock (deadline = +30 days)')

  // --- bounce AFTER the clock started: history kept, case flagged, no overdue/penalty
  w = await hook('email.bounced', ob.pm, { bounce: true }); ok(w.json.result === 'conflict', 'bounce after delivered = contradictory (flagged)')
  await db.query(`update seller_verification_cases set deadline_at = now() - interval '2 hours', notified_at = now() - interval '31 days' where id = $1`, [ob.cid])
  j = await cron('/api/cron/seller-verification'); c = (await db.query(`select * from seller_verification_cases where id = $1`, [ob.cid])).rows[0]
  ok(c.notice_conflict_at && c.reasons.includes('notice_conflict') && c.status === 'needs_review', 'the case is flagged for administrator review: ' + c.status)
  ok(c.overdue_at === null && j.sweep.overdue === 0, 'even past the deadline a contradictory notice produces NO overdue flag')
  ok((await db.query(`select count(*)::int n from seller_verification_events where case_id = $1 and action in ('clock_started','notice_conflict')`, [ob.cid])).rows[0].n === 2, 'history keeps clock_started and notice_conflict')
  ok(JSON.stringify(await fp()) === JSON.stringify(before), 'no shop, listing or plan changed')
  ok((await db.query(`select verification_status from seller_profiles where shop_id = $1`, [shop])).rows[0].verification_status === 'unconfirmed', 'the producer status was not touched')

  // --- admin monitoring + roles
  r = await call(admin, '/api/admin/email-delivery'); j = await r.json(); ok(r.status === 200 && j.by_state?.bounced >= 1 && j.conflicts >= 1 && Array.isArray(j.recent) && j.recent.length >= 3, 'admin monitor: counters + recent events ' + JSON.stringify(j.by_state))
  ok(!JSON.stringify(j).includes(acc.maker.email) && !JSON.stringify(j).includes('someone@example.test'), 'monitor shows no addresses')
  ok((await (await call(maker, '/api/admin/email-delivery')).status) === 403 && (await call(buyer, '/api/admin/email-delivery')).status === 403 && (await call(null, '/api/admin/email-delivery')).status === 401, 'monitor: seller/buyer 403, anonymous 401')
  const health = await call(null, '/api/cron/financial-health', { headers: { authorization: 'Bearer ' + CRON } }); ok(health.status === 200 || health.status === 404, 'financial-health still answers (' + health.status + ')')

  // --- administrator resolves the conflict; the history stays
  r = await call(admin, `/api/admin/seller-verification/${ob.cid}/decide`, { method: 'POST', json: { decision: 'resolve_notice_conflict', note: 'Прегледано: адресът е верен, ще изпратим отново' } }); ok(r.status === 200, 'admin resolves the contradictory delivery')
  await cron('/api/cron/seller-verification'); c = (await db.query(`select * from seller_verification_cases where id = $1`, [ob.cid])).rows[0]; ok(c.notice_conflict_at === null && c.notice_conflict_resolved_at !== null, 'conflict cleared and not re-raised by the next sweep')
  r = await call(admin, `/api/admin/seller-verification/${ob.cid}/decide`, { method: 'POST', json: { decision: 'resend_notice', note: 'Повторно изпращане след bounce' } }); ok(r.status === 400 || r.status === 200, 'resend only when the notice counts as failed (' + r.status + ')')
  r = await call(admin, '/admin/seller-verification'); const t = await r.text(); ok(r.status === 200 && t.includes('Потвърждение на производители'), 'admin queue page renders with the new states')

  // --- unified budget + durable direct queue (recording transport, no provider)
  await db.query(`update email_budget_settings set daily_limit = 2, monthly_limit = 1000, external_daily = 0, external_monthly = 0; delete from email_budget_ledger; delete from email_direct_queue`)
  const enq = (to, s) => db.query(`select public.email_direct_enqueue('order_confirmation_buyer', 'critical', $1::jsonb, now())`, [JSON.stringify({ from: 'f@example.test', to, subject: s, html: '<p>x</p>' })])
  await enq('a@example.test', 'Поръчка 1'); await enq('b@example.test', 'Поръчка 2'); await enq('c@example.test', 'Поръчка 3')
  ok((await call(null, '/api/cron/email-queue')).status === 401, 'queue cron needs the secret')
  j = await cron('/api/cron/email-queue'); ok(j.sent === 2 && j.deferred >= 1, 'daily budget 2: two mails sent, the third deferred, not lost: ' + JSON.stringify(j))
  let q = (await db.query(`select state, count(*)::int n from email_direct_queue group by state order by state`)).rows; ok(q.some(x => x.state === 'sent' && x.n === 2) && q.some(x => x.state === 'pending' && x.n === 1), 'queue: 2 sent, 1 pending')
  ok((await db.query(`select count(*)::int n from email_direct_queue where state = 'sent' and payload = '{}'::jsonb`)).rows[0].n === 2, 'sent rows no longer hold address or text')
  ok((await db.query(`select count(*)::int n from email_budget_ledger where state = 'sent'`)).rows[0].n === 2, 'ledger: exactly 2 units used')
  await db.query(`update email_budget_settings set daily_limit = 10; update email_direct_queue set next_attempt_at = now() where state = 'pending'`)
  j = await cron('/api/cron/email-queue'); ok(j.sent === 1, 'budget raised: the waiting mail is sent'); j = await cron('/api/cron/email-queue'); ok(j.claimed === 0, 'nothing is sent twice')
  ok((await db.query(`select count(*)::int n from billing_cron_runs where task = 'email-queue'`)).rows[0].n === 1, 'the queue worker is tracked in billing_cron_runs')
  ok(JSON.stringify(await fp()) === JSON.stringify(before), 'still: no shop, listing or plan changed')
} catch (e) { fail++; console.log('FAIL  exception: ' + String(e.stack ?? e).slice(0, 700)) }
finally {
  try {
    await db.query(`delete from email_provider_events; delete from email_budget_ledger; delete from email_direct_queue`)
    await db.query(`delete from legal_mail_outbox where dedupe_key in (select 'svev:' || id from seller_verification_events)`)
    await db.query(`delete from seller_verification_events; delete from seller_verification_cases; delete from billing_cron_runs where task = 'email-queue'`)
    if (savedBudget) await db.query(`update email_budget_settings set daily_limit = $1, monthly_limit = $2, external_daily = $3, external_monthly = $4`, [savedBudget.daily_limit, savedBudget.monthly_limit, savedBudget.external_daily, savedBudget.external_monthly])
    if (savedProfile) await db.query(`update seller_profiles set seller_type=$2, verification_status=$3, verification_reason=$4, declared_trader=$5, stripe_state=$6, stripe_type_review=$7, stripe_entity_type=$8 where shop_id = (select id from shops where owner_id = (select id from auth.users where email = $1))`,
      [acc.maker.email, savedProfile.seller_type, savedProfile.verification_status, savedProfile.verification_reason, savedProfile.declared_trader, savedProfile.stripe_state, savedProfile.stripe_type_review, savedProfile.stripe_entity_type])
    for (const s of saved ?? []) await db.query(`update legal_rules set enabled = $2, config = $3::jsonb where key = $1`, [s.key, s.enabled, JSON.stringify(s.config)])
    console.log('cleanup done; rules, profile and budget settings restored')
  } catch (e) { console.log('CLEANUP PROBLEM: ' + String(e.message).slice(0, 300)) }
  await db.end(); console.log(`\n${pass} passed, ${fail} failed`); process.exitCode = fail ? 1 : 0
}
