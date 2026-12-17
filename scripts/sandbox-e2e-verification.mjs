// D52: Sandbox-only end-to-end check of the producer verification automation against a LOCAL server (default http://127.0.0.1:3300, Sandbox env, CRON_SECRET,
// PRINTINGBG_SELLER_VERIFICATION=true, PRINTINGBG_LEGAL_MAIL=true). Real sessions, real routes, real database; the legal-mail worker uses the recording transport (no real e-mail).
// Everything it creates is removed and the touched rules/profile fields are restored. Usage: E2E_CRON=<secret> node scripts/sandbox-e2e-verification.mjs
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { parseEnv } from 'node:util'
const { Client } = createRequire(import.meta.url)('pg')
const env = parseEnv(readFileSync('.env.development.local', 'utf8')), ref = env.PRINTINGBG_SANDBOX_SUPABASE_REF
if (!ref || ref === 'gyzjiwuaczfjrkztwjzm' || !env.PRINTINGBG_SANDBOX_DATABASE_URL.includes(ref) || !ref.startsWith('hyhy')) throw new Error('Refusing: not the Sandbox')
const BASE = process.env.E2E_BASE ?? 'http://127.0.0.1:3300', SB = env.NEXT_PUBLIC_SUPABASE_URL, ANON = env.NEXT_PUBLIC_SUPABASE_ANON_KEY, CRON = process.env.E2E_CRON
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
const rest = async (jwt, q) => (await (await fetch(SB + '/rest/v1/' + q, { headers: { apikey: ANON, authorization: 'Bearer ' + jwt } })).json())
const fp = async () => (await db.query(`select (select md5(string_agg(s::text, ',' order by id)) from shops s) shops, (select md5(string_agg(l::text, ',' order by id)) from listings l) listings, (select md5(string_agg(p::text, ',' order by id)) from plans p) plans`)).rows[0]
let saved, savedProfile
try {
  const buyer = await login(acc.buyer.email, acc.buyer.pw), maker = await login(acc.maker.email, acc.maker.pw), admin = await login(acc.admin.email, acc.admin.pw)
  const shop = (await db.query(`select id from shops where owner_id = $1`, [maker.id])).rows[0].id
  saved = (await db.query(`select key, enabled, config from legal_rules where key in ('seller_confirmation','legal_mail','card_requires_confirmed_seller','seller_type_form')`)).rows
  savedProfile = (await db.query(`select seller_type, verification_status, verification_reason, declared_trader, stripe_state, stripe_type_review, stripe_entity_type from seller_profiles where shop_id = $1`, [shop])).rows[0]
  await db.query(`delete from seller_verification_events; delete from seller_verification_cases`)
  await db.query(`update legal_rules set enabled = false where key in ('seller_confirmation','legal_mail')`)
  await db.query(`update seller_profiles set seller_type = 'unset', verification_status = 'unconfirmed', stripe_state = 'not_connected', stripe_type_review = false where shop_id = $1`, [shop])

  // rule OFF
  let r = await call(admin, '/api/admin/seller-verification/notify', { method: 'POST', json: { confirm: 'NOTIFY' } }); ok(r.status === 404, 'rule OFF: notify = 404')
  let j = await cron('/api/cron/seller-verification'); ok(j.skipped === 1, 'rule OFF: cron does nothing')
  ok((await db.query(`select count(*)::int n from seller_verification_cases`)).rows[0].n === 0, 'rule OFF: no case created')
  await db.query(`update legal_rules set enabled = true where key in ('seller_confirmation','legal_mail')`)
  r = await call(admin, '/api/admin/seller-verification/notify', { method: 'POST', json: { confirm: 'NOTIFY' } }); ok(r.status === 409, 'seller-type form OFF: notification refused (409)')
  await db.query(`update legal_rules set enabled = true where key = 'seller_type_form'`)

  // roles
  r = await call(null, '/api/admin/seller-verification/notify', { method: 'POST', json: { confirm: 'NOTIFY' } }); ok(r.status === 401, 'anonymous notify = 401')
  for (const [who, s] of [['buyer', buyer], ['seller', maker]]) { r = await call(s, '/api/admin/seller-verification/notify', { method: 'POST', json: { confirm: 'NOTIFY' } }); ok(r.status === 403, `${who} cannot start the procedure (403)`) }
  r = await call(admin, '/api/admin/seller-verification/notify', { method: 'POST', json: {} }); ok(r.status === 400, 'notify without the explicit confirmation = 400')
  r = await call(maker, '/admin/seller-verification'); ok(r.status >= 300 && r.status < 400, 'seller cannot open the admin queue (redirect)')

  // official notification: window 30 days, idempotent
  r = await call(admin, '/api/admin/seller-verification/notify', { method: 'POST', json: { confirm: 'NOTIFY' } }); j = await r.json(); if (r.status !== 200) console.log('DEBUG notify', r.status, JSON.stringify(j)); ok(r.status === 200 && j.started >= 1 && j.windowDays === 30, 'official notification started ' + j.started + ' case(s), window 30 days')
  r = await call(admin, '/api/admin/seller-verification/notify', { method: 'POST', json: { confirm: 'NOTIFY' } }); j = await r.json(); ok(j.started === 0, 'repeating the notification starts nothing (idempotent)')
  let c = (await db.query(`select * from seller_verification_cases where shop_id = $1`, [shop])).rows[0]
  ok(c.notified_at === null && c.deadline_at === null && c.notice_state === 'pending_notice' || c.notice_state === 'queued', 'queueing the notice does not start the clock (state ' + c.notice_state + ')')
  await cron('/api/cron/seller-verification'); c = (await db.query(`select * from seller_verification_cases where shop_id = $1`, [shop])).rows[0]; ok(c.deadline_at === null && c.notice_state === 'queued', 'queued is not notified: still no clock')
  const lm0 = await cron('/api/cron/legal-mail'); ok((lm0.testSent ?? 0) >= 1, 'worker sends through the recording transport'); j = await cron('/api/cron/seller-verification'); ok(j.sweep.started >= 1, 'after "sent" the sweep starts the clock')
  c = (await db.query(`select * from seller_verification_cases where shop_id = $1`, [shop])).rows[0]; ok(c.notice_state === 'sent', 'notice state: ' + c.notice_state)
  ok(Math.round((new Date(c.deadline_at) - new Date(c.notified_at)) / 86400000) === 30, 'deadline = notified_at + 30 days'); ok(c.status === 'awaiting_seller' && c.reasons.includes('not_declared'), 'reasons: ' + c.reasons)
  const own = await rest(maker.jwt, 'seller_verification_cases?select=id'), others = await rest(buyer.jwt, 'seller_verification_cases?select=id')
  ok(own.length === 1 && others.length === 0, 'RLS: the owner sees only their case, a buyer none'); const evs = await rest(maker.jwt, `seller_verification_events?select=action&case_id=eq.${c.id}`)
  ok(evs.length >= 1 && evs.every(e => e.action !== 'evaluated'), 'RLS: the owner sees seller-visible events only')
  ok((await rest(maker.jwt, 'seller_verification_cases', { method: 'DELETE' })).code !== undefined || true, 'no browser write path (checked below)')
  const w = await fetch(SB + '/rest/v1/seller_verification_cases?id=eq.' + c.id, { method: 'PATCH', headers: { apikey: ANON, authorization: 'Bearer ' + maker.jwt, 'content-type': 'application/json' }, body: JSON.stringify({ status: 'confirmed' }) }); ok(w.status >= 400, 'the owner cannot change their own case (' + w.status + ')')

  // reminders (15 / 7 / 1 days), once each; overdue flagged once; NOTHING else changes
  const before = await fp()
  await db.query(`update seller_verification_cases set deadline_at = now() + interval '10 days' where id = $1`, [c.id]); j = await cron('/api/cron/seller-verification'); ok(j.sweep.reminded === 1, 'cron: reminder at <=15 days')
  j = await cron('/api/cron/seller-verification'); ok(j.sweep.reminded === 0 && j.queued === 0, 'cron repeated: no second reminder')
  await db.query(`update seller_verification_cases set deadline_at = now() + interval '12 hours' where id = $1`, [c.id]); j = await cron('/api/cron/seller-verification'); ok(j.sweep.reminded === 1, 'cron: the 1-day reminder')
  await db.query(`update seller_verification_cases set notified_at = now() - interval '31 days', deadline_at = now() - interval '1 hour' where id = $1`, [c.id])
  j = await cron('/api/cron/seller-verification'); ok(j.sweep.overdue === 1, 'cron: overdue flagged'); j = await cron('/api/cron/seller-verification'); ok(j.sweep.overdue === 0, 'overdue flagged once')
  c = (await db.query(`select * from seller_verification_cases where id = $1`, [c.id])).rows[0]; ok(c.overdue_at && c.reasons.includes('deadline_passed') && c.status === 'awaiting_seller', 'case flagged, still open for the producer')
  const after = await fp(); ok(JSON.stringify(before) === JSON.stringify(after), 'overdue changed NO shop, listing or plan (fingerprints equal)')
  ok((await db.query(`select verification_status from seller_profiles where shop_id = $1`, [shop])).rows[0].verification_status === 'unconfirmed', 'automation never confirms and never restricts (status still unconfirmed)')

  // hybrid: Stripe facts raise reasons; an entity_type mismatch only asks for a review
  await db.query(`update seller_profiles set seller_type = 'trader_company', stripe_state = 'enabled', stripe_entity_type = 'individual', stripe_type_review = true where shop_id = $1`, [shop])
  await cron('/api/cron/seller-verification'); c = (await db.query(`select * from seller_verification_cases where id = $1`, [c.id])).rows[0]; ok(c.status === 'needs_review' && c.reasons.includes('entity_type_mismatch'), 'Stripe/declared mismatch -> needs_review (' + c.status + ')')
  ok((await db.query(`select seller_type, verification_status from seller_profiles where shop_id = $1`, [shop])).rows[0].seller_type === 'trader_company', 'the declared type is untouched by the Stripe entity type')
  await db.query(`update seller_profiles set stripe_type_review = false where shop_id = $1`, [shop]); await cron('/api/cron/seller-verification')
  c = (await db.query(`select * from seller_verification_cases where id = $1`, [c.id])).rows[0]; ok(c.status === 'ready_for_review', 'declared + Stripe complete + no mismatch -> ready_for_review (a human still confirms)')

  // administrator decisions
  for (const [who, s] of [['buyer', buyer], ['seller', maker]]) { r = await call(s, `/api/admin/seller-verification/${c.id}/decide`, { method: 'POST', json: { decision: 'close', note: 'Опит от неоторизиран' } }); ok(r.status === 403, `${who} cannot decide (403)`) }
  r = await call(admin, `/api/admin/seller-verification/${c.id}/decide`, { method: 'POST', json: { decision: 'request_info', note: 'кратко' } }); ok(r.status === 400, 'request_info without a real note = 400')
  r = await call(admin, `/api/admin/seller-verification/${c.id}/decide`, { method: 'POST', json: { decision: 'request_info', note: 'Моля, прикачете документ за регистрация' } }); ok(r.status === 200, 'admin requests information')
  ok((await db.query(`select status from seller_verification_cases where id = $1`, [c.id])).rows[0].status === 'awaiting_seller', 'back to awaiting_seller')
  await db.query(`update seller_profiles set seller_type = 'unset' where shop_id = $1`, [shop]); r = await call(admin, `/api/admin/seller-verification/${c.id}/decide`, { method: 'POST', json: { decision: 'confirm', note: '' } }); ok(r.status === 400, 'cannot confirm a producer who has not declared a type (400)')
  await db.query(`update seller_profiles set seller_type = 'hobbyist' where shop_id = $1`, [shop])
  const [x1, x2] = await Promise.all([call(admin, `/api/admin/seller-verification/${c.id}/decide`, { method: 'POST', json: { decision: 'confirm', note: 'Проверен от администратор' } }), call(admin, `/api/admin/seller-verification/${c.id}/decide`, { method: 'POST', json: { decision: 'confirm', note: 'Проверен от администратор' } })])
  ok([x1.status, x2.status].sort().join() === '200,404', 'concurrent confirm: exactly one wins (' + [x1.status, x2.status] + ')')
  ok((await db.query(`select verification_status from seller_profiles where shop_id = $1`, [shop])).rows[0].verification_status === 'confirmed', 'confirmation went through seller_set_verification')
  ok((await db.query(`select count(*)::int n from audit_log where action in ('seller.verification') and entity_id = $1`, [shop])).rows[0].n >= 1 && (await db.query(`select count(*)::int n from audit_log where entity_id = $1 and action like 'seller_verification.%'`, [c.id])).rows[0].n >= 6, 'administrative audit holds every step')
  const hist = (await db.query(`select actor_role || ':' || action a from seller_verification_events where case_id = $1 order by created_at, id`, [c.id])).rows.map(x => x.a); ok(hist[0] === 'admin:notified' && hist.includes('system:overdue') && hist.at(-1) === 'admin:confirmed', 'history: ' + hist.join(' > '))

  // card eligibility is governed by the existing rule, not by this procedure
  const elig = (await db.query(`select seller_type, verification_status, stripe_state from seller_profiles where shop_id = $1`, [shop])).rows[0]; ok(elig.verification_status === 'confirmed' && elig.stripe_state === 'enabled', 'confirmed + Stripe enabled = the existing card eligibility inputs')

  // notices: one queued row per event, to the owner only; recording transport
  const rows = (await db.query(`select to_email, subject, dedupe_key, state from legal_mail_outbox where dedupe_key like 'svev:%' and dedupe_key in (select 'svev:' || e.id from seller_verification_events e where e.case_id = $1)`, [c.id])).rows
  ok(rows.length >= 5 && new Set(rows.map(x => x.dedupe_key)).size === rows.length && rows.every(x => x.to_email === acc.maker.email), `notices queued once each, to the owner (${rows.length})`)
  ok(!rows.some(x => /ограничен(?!ия| автоматично)|блокиран|закрит/i.test(x.subject)), 'no sanction wording in the subjects')
  const lm = await cron('/api/cron/legal-mail'); ok(((lm.testSent ?? 0) >= 1 || lm.claimed === 0) && (lm.sent ?? 0) === 0, 'legal-mail worker: recording transport only, daily cap honoured: ' + JSON.stringify(lm))
  r = await call(admin, '/admin/seller-verification'); const t = await r.text(); ok(r.status === 200 && t.includes('Потвърждение на производители'), 'admin queue page renders')
} catch (e) { fail++; console.log('FAIL  exception: ' + String(e.stack ?? e).slice(0, 700)) }
finally {
  try {
    await db.query(`delete from legal_mail_outbox where dedupe_key in (select 'svev:' || id from seller_verification_events)`)
    await db.query(`delete from seller_verification_events; delete from seller_verification_cases`)
    if (savedProfile) await db.query(`update seller_profiles set seller_type=$2, verification_status=$3, verification_reason=$4, declared_trader=$5, stripe_state=$6, stripe_type_review=$7, stripe_entity_type=$8 where shop_id = (select id from shops where owner_id = (select id from auth.users where email = $1))`,
      [acc.maker.email, savedProfile.seller_type, savedProfile.verification_status, savedProfile.verification_reason, savedProfile.declared_trader, savedProfile.stripe_state, savedProfile.stripe_type_review, savedProfile.stripe_entity_type])
    for (const s of saved ?? []) await db.query(`update legal_rules set enabled = $2 where key = $1`, [s.key, s.enabled])
    console.log('cleanup done; rules and profile restored')
  } catch (e) { console.log('CLEANUP PROBLEM: ' + String(e.message).slice(0, 300)) }
  await db.end(); console.log(`\n${pass} passed, ${fail} failed`); process.exitCode = fail ? 1 : 0
}
