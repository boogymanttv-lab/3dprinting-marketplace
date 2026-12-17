// D51.1: Sandbox-only end-to-end check of the order complaints system against a LOCAL server (default http://127.0.0.1:3300, started with Sandbox env,
// CRON_SECRET, PRINTINGBG_ORDER_COMPLAINTS=true, PRINTINGBG_LEGAL_MAIL=true). Isolated data (tagged E2E-D51), real Supabase Auth sessions, real Storage uploads/downloads,
// removed at the end; the rules are restored. Refuses to run against anything but the Sandbox. No real e-mail: the legal-mail worker uses the Sandbox recording transport.
// Usage: node scripts/sandbox-e2e-complaints.mjs   (env: NODE_PATH with pg; E2E_CRON=<CRON_SECRET of the server>)
import { readFileSync } from 'node:fs'
import { createHash, randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { parseEnv } from 'node:util'
const { Client } = createRequire(import.meta.url)('pg')
const env = parseEnv(readFileSync('.env.development.local', 'utf8'))
const ref = env.PRINTINGBG_SANDBOX_SUPABASE_REF
if (!ref || ref === 'gyzjiwuaczfjrkztwjzm' || !env.PRINTINGBG_SANDBOX_DATABASE_URL.includes(ref) || !ref.startsWith('hyhy')) throw new Error('Refusing: not the Sandbox')
const BASE = process.env.E2E_BASE ?? 'http://127.0.0.1:3300', SB = env.NEXT_PUBLIC_SUPABASE_URL, ANON = env.NEXT_PUBLIC_SUPABASE_ANON_KEY, SERVICE = env.SUPABASE_SERVICE_ROLE_KEY, CRON = process.env.E2E_CRON
const acc = Object.fromEntries(readFileSync(process.env.USERPROFILE + '/.3dprintingbg-sandbox-review-accounts.txt', 'utf8').split(/\r?\n/).map(l => l.trim().split(/\s+/)).filter(p => ['buyer', 'maker', 'admin'].includes(p[0])).map(p => [p[0], { email: p[1], pw: p[2] }]))
const db = new Client({ connectionString: env.PRINTINGBG_SANDBOX_DATABASE_URL, ssl: { rejectUnauthorized: false } }); await db.connect()
let pass = 0, fail = 0; const ok = (c, n) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}`) }
async function login(email, pw) {
  const r = await (await fetch(SB + '/auth/v1/token?grant_type=password', { method: 'POST', headers: { apikey: ANON, 'content-type': 'application/json' }, body: JSON.stringify({ email, password: pw }) })).json()
  const val = 'base64-' + Buffer.from(JSON.stringify(r)).toString('base64url'), name = `sb-${ref}-auth-token`, chunks = val.match(/.{1,3000}/g)
  return { id: r.user.id, jwt: r.access_token, cookie: (chunks.length === 1 ? [[name, val]] : chunks.map((c, i) => [`${name}.${i}`, c])).map(([k, v]) => `${k}=${v}`).join('; ') }
}
const call = (s, path, init = {}) => fetch(BASE + path, { redirect: 'manual', ...init, headers: { ...(s ? { cookie: s.cookie } : {}), ...(init.json ? { 'content-type': 'application/json' } : {}), ...init.headers }, body: init.json ? JSON.stringify(init.json) : init.body })
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
const pdf = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n')
const upload = (s, id, bytes, name) => { const f = new FormData(); f.set('file', new File([bytes], name)); return call(s, `/api/order-complaints/${id}/evidence`, { method: 'POST', body: f }) }
const TAG = 'E2E-D51'; const created = { users: [], orders: [] }
let saved
try {
  const buyer = await login(acc.buyer.email, acc.buyer.pw), maker = await login(acc.maker.email, acc.maker.pw), admin = await login(acc.admin.email, acc.admin.pw)
  const otherEmail = `${TAG.toLowerCase()}-${Date.now()}@example.test`, otherPw = randomUUID() + 'Aa1!'
  const cu = await (await fetch(SB + '/auth/v1/admin/users', { method: 'POST', headers: { apikey: SERVICE, authorization: 'Bearer ' + SERVICE, 'content-type': 'application/json' }, body: JSON.stringify({ email: otherEmail, password: otherPw, email_confirm: true }) })).json()
  created.users.push(cu.id); const other = await login(otherEmail, otherPw)
  const shop = (await db.query(`select id from shops where owner_id = $1`, [maker.id])).rows[0]; const listing = (await db.query(`select id from listings where shop_id = $1 limit 1`, [shop.id])).rows[0]
  const order = async () => { const r = await db.query(`insert into orders(buyer_id, shop_id, listing_id, listing_title, listing_price, quantity, total_amount) values ($1,$2,$3,$4,10,1,10) returning id`, [buyer.id, shop.id, listing.id, TAG + ' test order']); created.orders.push(r.rows[0].id); return r.rows[0].id }
  const O1 = await order(), O2 = await order()
  saved = (await db.query(`select key, enabled from legal_rules where key in ('order_complaints','legal_mail')`)).rows
  await db.query(`update legal_rules set enabled = false where key in ('order_complaints','legal_mail')`)

  // --- rule OFF: everything is a 404 and nothing leaks
  let r = await call(buyer, '/api/order-complaints', { method: 'POST', json: { order_id: O1, category: 'defect', body: 'Артикулът е с дефект' } }); ok(r.status === 404, 'rule OFF: POST complaint = 404')
  r = await call(maker, `/api/order-complaints/${randomUUID()}`); ok(r.status === 404, 'rule OFF: GET = 404')
  r = await call(null, '/api/cron/order-complaints', { headers: { authorization: 'Bearer ' + CRON } }); ok(r.status === 200 && (await r.json()).skipped === 1, 'rule OFF: cron does nothing')
  r = await call(buyer, `/dashboard/my-orders?order=${O1}`); ok(r.status === 200 && !(await r.text()).includes('Подай рекламация'), 'rule OFF: buyer page has no complaint block')
  await db.query(`update legal_rules set enabled = true where key in ('order_complaints','legal_mail')`)

  // --- authentication / IDOR on submit
  r = await call(null, '/api/order-complaints', { method: 'POST', json: { order_id: O1, category: 'defect', body: 'Артикулът е с дефект' } }); ok(r.status === 401, 'anonymous submit = 401')
  r = await call(other, '/api/order-complaints', { method: 'POST', json: { order_id: O1, category: 'defect', body: 'Опит за чужда поръчка' } }); ok(r.status === 404, 'IDOR: another user cannot file on my order (404)')
  r = await call(maker, '/api/order-complaints', { method: 'POST', json: { order_id: O1, category: 'defect', body: 'Опит от производителя' } }); ok(r.status === 404, 'the shop owner cannot file on a buyer order')
  r = await call(buyer, '/api/order-complaints', { method: 'POST', json: { order_id: O1, category: 'defect', body: 'x' } }); ok(r.status === 400, 'too short = 400')
  const [d1, d2] = await Promise.all([call(buyer, '/api/order-complaints', { method: 'POST', json: { order_id: O1, category: 'defect', body: 'Артикулът е с дефект' } }), call(buyer, '/api/order-complaints', { method: 'POST', json: { order_id: O1, category: 'defect', body: 'Артикулът е с дефект' } })])
  ok([d1.status, d2.status].sort().join() === '200,409', 'concurrent duplicate submit: one 200, one 409 (' + [d1.status, d2.status] + ')')
  const C1 = (await db.query(`select id from order_complaints where order_id = $1`, [O1])).rows[0].id

  // --- view
  for (const [who, s, st] of [['buyer', buyer, 200], ['seller', maker, 200], ['admin', admin, 200], ['other', other, 404], ['anonymous', null, 401]]) { r = await call(s, `/api/order-complaints/${C1}`); ok(r.status === st, `view as ${who} = ${st}`) }

  // --- evidence: upload/download, access control, validation
  r = await upload(other, C1, png, 'x.png'); ok(r.status === 404, 'IDOR: other user cannot upload evidence'); ok((await db.query(`select count(*)::int n from order_complaint_evidence where complaint_id = $1`, [C1])).rows[0].n === 0, '…and nothing was stored')
  r = await upload(buyer, C1, Buffer.from('MZ' + 'x'.repeat(100)), 'virus.png'); ok(r.status === 400, 'a non-image/PDF named .png is refused (content sniffing)')
  r = await upload(buyer, C1, Buffer.alloc(5 * 1024 * 1024 + 10, 1), 'big.png'); ok(r.status === 400, 'over 5 MB refused')
  r = await upload(buyer, C1, png, 'photo.png'); ok(r.status === 200, 'buyer uploads PNG'); r = await upload(maker, C1, pdf, 'doc.pdf'); ok(r.status === 200, 'seller uploads PDF')
  const ev = (await db.query(`select id, path, mime, sha256 from order_complaint_evidence where complaint_id = $1 order by created_at`, [C1])).rows; ok(ev.length === 2, '2 evidence rows')
  for (const [who, s] of [['buyer', buyer], ['seller', maker], ['admin', admin]]) { r = await call(s, `/api/order-complaints/evidence/${ev[0].id}`); const loc = r.headers.get('location')
    ok(r.status === 302 && loc?.includes('/object/sign/order-complaint-evidence/') && r.headers.get('cache-control') === 'no-store', `${who} download = 302 to a signed URL`)
    if (who === 'buyer') { const f = await fetch(loc); const b = Buffer.from(await f.arrayBuffer()); ok(f.status === 200 && createHash('sha256').update(b).digest('hex') === ev[0].sha256, 'signed URL returns the exact bytes (sha256 match)') } }
  for (const [who, s, st] of [['other', other, 404], ['anonymous', null, 401]]) { r = await call(s, `/api/order-complaints/evidence/${ev[0].id}`); ok(r.status === st, `download as ${who} = ${st}`) }
  // direct Storage access with browser credentials must fail (no policy on the bucket, bucket is private)
  const direct = async (url, jwt) => (await fetch(SB + url, { headers: { apikey: ANON, authorization: 'Bearer ' + jwt } })).status
  for (const [who, jwt] of [['anon key', ANON], ['buyer JWT', buyer.jwt], ['seller JWT', maker.jwt], ['other JWT', other.jwt]]) {
    const a = await direct(`/storage/v1/object/public/order-complaint-evidence/${ev[0].path}`, jwt), b = await direct(`/storage/v1/object/authenticated/order-complaint-evidence/${ev[0].path}`, jwt)
    ok(a >= 400 && b >= 400, `direct Storage read as ${who} denied (public ${a}, authenticated ${b})`)
    const l = await fetch(SB + '/storage/v1/object/list/order-complaint-evidence', { method: 'POST', headers: { apikey: ANON, authorization: 'Bearer ' + jwt, 'content-type': 'application/json' }, body: JSON.stringify({ prefix: C1, limit: 10 }) }); const lj = await l.json().catch(() => null)
    ok(l.status >= 400 || (Array.isArray(lj) && lj.length === 0), `direct Storage list as ${who} shows nothing`)
    const w = await fetch(SB + `/storage/v1/object/order-complaint-evidence/${C1}/evil-${who.replace(/\W/g, '')}.png`, { method: 'POST', headers: { apikey: ANON, authorization: 'Bearer ' + jwt, 'content-type': 'image/png' }, body: png }); ok(w.status >= 400, `direct Storage write as ${who} denied (${w.status})`) }

  // --- seller answer, escalation, admin decision, roles
  r = await call(buyer, `/api/order-complaints/${C1}/respond`, { method: 'POST', json: { response: 'Купувачът не може да отговаря' } }); ok(r.status === 404, 'buyer cannot answer as seller')
  r = await call(other, `/api/order-complaints/${C1}/respond`, { method: 'POST', json: { response: 'Непознат не може да отговаря' } }); ok(r.status === 404, 'other cannot answer')
  const [a1, a2] = await Promise.all([call(maker, `/api/order-complaints/${C1}/respond`, { method: 'POST', json: { response: 'Ще изпратим заместител' } }), call(maker, `/api/order-complaints/${C1}/respond`, { method: 'POST', json: { response: 'Ще изпратим заместител' } })])
  ok([a1.status, a2.status].sort().join() === '200,404', 'double answer: exactly one wins (' + [a1.status, a2.status] + ')')
  r = await call(maker, `/api/order-complaints/${C1}/close`, { method: 'POST', json: {} }); ok(r.status === 404, 'seller cannot close the buyer’s complaint')
  r = await call(buyer, `/api/order-complaints/${C1}/escalate`, { method: 'POST', json: { reason: 'Не съм доволен' } }); ok(r.status === 200, 'buyer escalates')
  for (const [who, s, st] of [['buyer', buyer, 403], ['seller', maker, 403], ['other', other, 403], ['admin', admin, 200]]) { r = await call(s, `/api/admin/order-complaints/${C1}/decide`, { method: 'POST', json: { response: 'Решение на администратор', close: false } }); ok(r.status === st || (who === 'admin' && r.status === 200), `decide as ${who} = ${st}`) }
  r = await call(buyer, `/api/order-complaints/${C1}/close`, { method: 'POST', json: { note: 'Получих заместител' } }); ok(r.status === 200, 'buyer closes')
  r = await call(maker, `/api/order-complaints/${C1}/respond`, { method: 'POST', json: { response: 'Закъснял отговор след край' } }); ok(r.status === 404, 'closed complaint is final')
  r = await upload(buyer, C1, png, 'late.png'); ok(r.status === 400 && (await db.query(`select count(*)::int n from order_complaint_evidence where complaint_id=$1`, [C1])).rows[0].n === 2, 'evidence after close refused and the uploaded object is removed')
  const objs = await (await fetch(SB + '/storage/v1/object/list/order-complaint-evidence', { method: 'POST', headers: { apikey: SERVICE, authorization: 'Bearer ' + SERVICE, 'content-type': 'application/json' }, body: JSON.stringify({ prefix: C1, limit: 50 }) })).json(); ok(objs.length === 2, 'no orphan objects in the bucket (' + objs.length + ')')

  // --- pages render for each role
  for (const [who, s, path, needle] of [['buyer', buyer, `/dashboard/my-orders?order=${O2}`, 'Подай рекламация'], ['seller', maker, `/dashboard/orders?order=${O1}`, 'История'], ['admin', admin, '/admin/order-complaints', 'Ескалирани рекламации'], ['buyer', buyer, `/dashboard/my-orders?order=${O1}`, 'Проблемът е решен']]) {
    r = await call(s, path); const t = await r.text(); ok(r.status === 200 && (needle === 'Проблемът е решен' ? t.includes('Приключена') : t.includes(needle)), `page ${who} ${path.split('?')[0]} shows "${needle === 'Проблемът е решен' ? 'Приключена' : needle}"`) }
  r = await call(maker, '/admin/order-complaints'); ok(r.status >= 300 && r.status < 400, 'seller cannot open the admin queue (redirect)')

  // --- cron: reminder at 48 h, escalation at 72 h, notices queued, legal-mail worker (recording transport), idempotence
  r = await call(buyer, '/api/order-complaints', { method: 'POST', json: { order_id: O2, category: 'not_received', body: 'Поръчката не е получена' } }); ok(r.status === 200, 'second complaint filed')
  const C2 = (await db.query(`select id from order_complaints where order_id = $1`, [O2])).rows[0].id
  const cron = async p => (await call(null, p, { headers: { authorization: 'Bearer ' + CRON } }))
  r = await call(null, '/api/cron/order-complaints'); ok(r.status === 401, 'cron without secret = 401')
  await db.query(`update order_complaints set remind_at = now() - interval '1 minute' where id = $1`, [C2]); let j = await (await cron('/api/cron/order-complaints')).json(); ok(j.sweep?.reminded === 1, 'cron: 48 h reminder marked')
  j = await (await cron('/api/cron/order-complaints')).json(); ok(j.sweep?.reminded === 0 && j.queued === 0, 'cron repeated: nothing new (idempotent)')
  await db.query(`update order_complaints set escalate_at = now() - interval '1 minute' where id = $1`, [C2]); j = await (await cron('/api/cron/order-complaints')).json(); ok(j.sweep?.escalated === 1, 'cron: 72 h escalation marked')
  ok((await db.query(`select status, escalated_by from order_complaints where id = $1`, [C2])).rows[0].escalated_by === 'system', 'escalated_by = system')
  const outbox = (await db.query(`select to_email, subject, state, dedupe_key from legal_mail_outbox where dedupe_key like 'ocev:%' and dedupe_key in (select 'ocev:' || e.id || ':' || p from order_complaint_events e, unnest(array['buyer','seller']) p where e.complaint_id in ($1,$2))`, [C1, C2])).rows
  ok(outbox.length >= 8 && new Set(outbox.map(o => o.dedupe_key)).size === outbox.length, `notices queued with unique dedupe keys (${outbox.length})`)
  ok(outbox.filter(o => /Напомняне/.test(o.subject)).length === 1 && outbox.filter(o => /Напомняне/.test(o.subject))[0].to_email === maker_email(), 'the reminder is queued once, to the seller only')
  function maker_email() { return acc.maker.email }
  const lm = await (await cron('/api/cron/legal-mail')).json(); ok((lm.testSent ?? 0) >= 1 && (lm.sent ?? 0) === 0, 'legal-mail worker used the recording transport (no real e-mail): ' + JSON.stringify(lm))
  const done = (await db.query(`select count(*)::int n from legal_mail_outbox where dedupe_key like 'ocev:%' and state = 'sent'`)).rows[0].n; ok(done >= 1, 'outbox rows moved to sent')
  const adminQ = await (await call(admin, '/admin/order-complaints')).text(); ok(adminQ.includes('автоматично') && adminQ.includes('Запиши решение'), 'admin queue lists the system-escalated case with the decision form'); if (!adminQ.includes('Запиши решение')) console.log('DEBUG', adminQ.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 700), '| has автоматично:', adminQ.includes('автоматично'), '| has Запиши:', adminQ.includes('Запиши'))
  r = await call(admin, `/api/admin/order-complaints/${C2}/decide`, { method: 'POST', json: { response: 'Решение: ще се свържем с двете страни', close: true } }); ok(r.status === 200, 'admin decides and closes')
  const hist = (await db.query(`select actor_role||':'||action a from order_complaint_events where complaint_id = $1 order by created_at, id`, [C2])).rows.map(x => x.a).join(' > '); ok(hist === 'buyer:submitted > system:reminded > system:escalated > admin:admin_decision', 'history: ' + hist)
  ok((await db.query(`select count(*)::int n from audit_log where entity_id = $1 and action like 'order_complaint.%'`, [C2])).rows[0].n === 5, 'administrative audit has every step (submit, remind, escalate, decision, close)')
} catch (e) { fail++; console.log('FAIL  exception: ' + String(e.stack ?? e).slice(0, 600)) }
finally {
  try {
    const ids = (await db.query(`select id from order_complaints where order_id = any($1)`, [created.orders])).rows.map(x => x.id)
    for (const id of ids) { const l = await (await fetch(SB + '/storage/v1/object/list/order-complaint-evidence', { method: 'POST', headers: { apikey: SERVICE, authorization: 'Bearer ' + SERVICE, 'content-type': 'application/json' }, body: JSON.stringify({ prefix: id, limit: 100 }) })).json()
      if (l.length) await fetch(SB + '/storage/v1/object/order-complaint-evidence', { method: 'DELETE', headers: { apikey: SERVICE, authorization: 'Bearer ' + SERVICE, 'content-type': 'application/json' }, body: JSON.stringify({ prefixes: l.map(o => `${id}/${o.name}`) }) }) }
    await db.query(`delete from legal_mail_outbox where dedupe_key in (select 'ocev:' || e.id || ':' || p from order_complaint_events e, unnest(array['buyer','seller']) p where e.complaint_id = any($1))`, [ids])
    await db.query(`delete from order_complaint_evidence where complaint_id = any($1)`, [ids]); await db.query(`delete from order_complaint_events where complaint_id = any($1)`, [ids]); await db.query(`delete from order_complaints where id = any($1)`, [ids])
    await db.query(`delete from orders where id = any($1)`, [created.orders])
    for (const u of created.users) await fetch(SB + '/auth/v1/admin/users/' + u, { method: 'DELETE', headers: { apikey: SERVICE, authorization: 'Bearer ' + SERVICE } })
    for (const s of saved ?? []) await db.query(`update legal_rules set enabled = $2 where key = $1`, [s.key, s.enabled])
    console.log('cleanup done; rules restored')
  } catch (e) { console.log('CLEANUP PROBLEM: ' + String(e.message).slice(0, 300)) }
  await db.end(); console.log(`\n${pass} passed, ${fail} failed`); process.exitCode = fail ? 1 : 0
}
