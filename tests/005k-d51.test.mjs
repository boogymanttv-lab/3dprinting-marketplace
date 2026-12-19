import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import ts from 'typescript'
import { PGlite } from '@electric-sql/pglite'

// D51: complete order complaints system. Real PostgreSQL (PGlite) for access/IDOR/concurrency/history/notices, pure TypeScript helpers loaded from source, and source checks of
// the routes (gate first, rule-off => 404, cron flag). Nothing here touches Production, e-mail providers or Storage.
const require = createRequire(import.meta.url)
const F = n => readFileSync(new URL('../' + n, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const load = (file, modules = {}) => {
  const code = ts.transpileModule(F('src/lib/' + file + '.ts'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText
  const exports = {}; new Function('exports', 'require', 'process', code)(exports, n => (n in modules ? modules[n] : require(n)), process); return exports
}
const delivery = load('email-delivery')
const legalMail = load('foundation/legal-mail', { '@/lib/email': {}, '@/lib/email-delivery': delivery, '@/lib/email-budget': load('email-budget', { '@/lib/email-delivery': delivery }) })
const oc = load('foundation/order-complaints', { '@/lib/foundation/legal-mail': legalMail })

const SHOP = '00000000-0000-0000-0000-0000000000a1', OWNER = '00000000-0000-0000-0000-0000000000b1', BUYER = '00000000-0000-0000-0000-0000000000c1', OTHER = '00000000-0000-0000-0000-0000000000c2'
const STAFF = '00000000-0000-0000-0000-0000000000f1', ORDER = '00000000-0000-0000-0000-0000000000e1', ORDER2 = '00000000-0000-0000-0000-0000000000e2', OWN = '00000000-0000-0000-0000-0000000000e3'
const q = async (db, s, p) => (await db.query(s, p)).rows
const SHA = 'a'.repeat(64)

async function boot() {
  const db = new PGlite()
  await db.exec(`create role anon; create role authenticated; create role service_role;
    create schema auth; create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create table auth.users(id uuid primary key, email text);
    insert into auth.users values ('${OWNER}','seller@example.test'), ('${BUYER}','buyer@example.test'), ('${OTHER}','other@example.test');
    create table public.shops(id uuid primary key, owner_id uuid);
    create table public.orders(id uuid primary key, buyer_id uuid, shop_id uuid, status text);
    create table public.legal_rules(key text primary key, enabled boolean not null default false, config jsonb not null default '{}', description text not null, updated_at timestamptz default now(), updated_by uuid);
    insert into legal_rules(key, description, config) values ('terms_notice', 'x', '{"min_notice_days": 15}');
    create table public.audit_log(id serial primary key, actor uuid, role text, action text, entity_id text);
    create function public.audit_record(p_actor uuid, p_role text, p_action text, p_entity_type text, p_entity_id text, p_outcome text default 'ok', p_metadata jsonb default '{}') returns bigint language plpgsql as $$ begin insert into public.audit_log(actor, role, action, entity_id) values (p_actor, p_role, p_action, p_entity_id); return 1; end $$;
    create function public.is_shop_owner(p_shop uuid) returns boolean language sql stable security definer as $$ select exists (select 1 from public.shops s where s.id = p_shop and s.owner_id = auth.uid()) $$;
    create function public.plan_transition_apply(uuid) returns integer language sql as $$ select 0 $$;
    create table public.legal_mail_outbox(id uuid primary key default gen_random_uuid(), dedupe_key text not null unique, kind text not null check (kind in ('complaint_response')), to_email text not null, subject text not null, body text not null,
      state text not null default 'pending', attempts int not null default 0, hold_until timestamptz, sent_at timestamptz, created_at timestamptz not null default now());
    create function public.legal_mail_enqueue(p_dedupe text, p_kind text, p_to text, p_subject text, p_body text) returns uuid language plpgsql security definer as $$ declare i uuid; begin
      insert into public.legal_mail_outbox(dedupe_key, kind, to_email, subject, body) values (p_dedupe, p_kind, p_to, p_subject, p_body) on conflict (dedupe_key) do nothing returning id into i;
      if i is null then select id into i from public.legal_mail_outbox where dedupe_key = p_dedupe; end if; return i; end $$;
    insert into shops values ('${SHOP}','${OWNER}'); insert into orders values ('${ORDER}','${BUYER}','${SHOP}','new'), ('${ORDER2}','${BUYER}','${SHOP}','new'), ('${OWN}','${OWNER}','${SHOP}','new');`)
  const k1 = F('supabase/production/005k-01-d49-business-decisions.sql')
  await db.exec(k1.slice(k1.indexOf('-- ===== B3 / B4')).replace(/^commit;\s*$/m, ''))
  const k2 = F('supabase/production/005k-02-order-complaints-system.sql')
  await db.exec(k2); await db.exec(k2)
  await db.exec(`grant usage on schema auth to authenticated, anon; grant usage on schema public to authenticated, anon, service_role; grant select on public.shops to authenticated`)
  return db
}
const submit = (db, order = ORDER, buyer = BUYER) => q(db, `select public.order_complaint_submit($1,$2,'defect','Артикулът е с дефект') id`, [order, buyer]).then(r => r[0].id)
const call = async (db, fn, ...args) => (await q(db, `select public.${fn}(${args.map((_, i) => '$' + (i + 1)).join(',')}) r`, args))[0].r
const events = async (db, id) => (await q(db, `select actor_role, action from order_complaint_events where complaint_id = $1 order by created_at, id`, [id])).map(e => e.actor_role + ':' + e.action)
function fakeAdmin(db) {
  return { rpc(name, args = {}) {
    const keys = Object.keys(args), run = async () => { try {
      const r = await db.query(`select * from public.${name}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')})`, keys.map(k => args[k]))
      return { data: r.fields.length > 1 || name === 'order_complaint_pending_notices' ? r.rows : r.rows[0]?.[r.fields[0].name] ?? null, error: null }
    } catch (e) { return { data: null, error: { message: e.message } } } }
    return { then: (a, b) => run().then(a, b), throwOnError: () => run().then(r => { if (r.error) throw new Error(r.error.message); return r }) }
  } }
}

test('install is repeatable; the new tables/functions are closed to browser roles; the bucket is private with no storage policy', async () => {
  const db = await boot()
  await db.exec(`set role authenticated; set test.uid = '${BUYER}'`)
  for (const s of [`select public.order_complaint_close('${OWN}','${BUYER}','x')`, `select public.order_complaint_view('${OWN}','${BUYER}',true)`, `select public.order_complaints_sweep()`, `select public.order_complaint_pending_notices(5)`,
    `insert into order_complaint_events(complaint_id, actor_role, action) values (gen_random_uuid(),'buyer','closed')`, `update order_complaints set status='closed'`, `delete from order_complaint_evidence`])
    await assert.rejects(db.query(s), /permission denied|violates|foreign key/, s)
  await db.exec('reset role')
  for (const t of ['order_complaints', 'order_complaint_events', 'order_complaint_evidence']) { await db.exec('set role service_role'); assert.equal((await q(db, `select count(*)::int n from ${t}`))[0].n >= 0, true, 'service_role reads ' + t); await assert.rejects(db.query(`delete from ${t}`), /permission denied/); await db.exec('reset role') }
  const sql = F('supabase/production/005k-02-order-complaints-system.sql')
  assert.match(sql, /public = false|false, 5242880/); assert.ok(!/policy[^;]*storage\.objects/i.test(sql), 'no policy on storage.objects: only the server reads/writes')
  assert.ok(!/to authenticated[^;]*insert|grant (insert|update|delete)/i.test(sql))
})

test('lifecycle with roles/IDOR: only the right party can act; every step is in the history and the audit', async () => {
  const db = await boot()
  await assert.rejects(submit(db, ORDER, OTHER), /not_found/); await assert.rejects(submit(db, OWN, OWNER), /not_found/, 'a shop owner cannot complain about an order of their own shop')
  const id = await submit(db)
  await assert.rejects(submit(db, ORDER, BUYER), /already_open/)
  assert.equal(await call(db, 'order_complaint_respond', id, BUYER, 'Купувачът не може да отговаря'), false)
  assert.equal(await call(db, 'order_complaint_respond', id, OTHER, 'Непознат не може да отговаря'), false)
  assert.equal(await call(db, 'order_complaint_close', id, OWNER, 'x'), false, 'the seller cannot close the buyer’s complaint')
  assert.equal(await call(db, 'order_complaint_close', id, OTHER, 'x'), false)
  assert.equal(await call(db, 'order_complaint_escalate', id, OTHER, 'x'), false)
  await assert.rejects(call(db, 'order_complaint_respond', id, OWNER, 'кратко'), /response_required/)
  assert.equal(await call(db, 'order_complaint_respond', id, OWNER, 'Ще изпратим заместител'), true)
  assert.equal(await call(db, 'order_complaint_escalate', id, BUYER, 'Не съм доволен'), true)
  assert.equal(await call(db, 'order_complaint_escalate', id, BUYER, 'пак'), false, 'already escalated')
  assert.equal(await call(db, 'order_complaint_admin_decide', id, STAFF, 'operator', 'Решение: заместител', false), true)
  assert.equal(await call(db, 'order_complaint_close', id, BUYER, 'Получих заместител'), true)
  assert.equal(await call(db, 'order_complaint_close', id, BUYER, 'пак'), false)
  assert.equal(await call(db, 'order_complaint_respond', id, OWNER, 'Закъснял отговор след край'), false, 'closed complaints are final')
  assert.deepEqual(await events(db, id), ['buyer:submitted', 'seller:responded', 'buyer:escalated', 'admin:admin_decision', 'buyer:closed'])
  const audit = (await q(db, `select action, role from audit_log where entity_id = $1 order by id`, [id])).map(a => a.action + ':' + a.role)
  assert.deepEqual(audit, ['order_complaint.submitted:buyer', 'order_complaint.responded:seller', 'order_complaint.escalated:buyer', 'order_complaint.admin_decision:admin', 'order_complaint.closed:buyer'])
  const [row] = await q(db, `select status, closed_by_role, resolution from order_complaints where id = $1`, [id]); assert.deepEqual({ ...row }, { status: 'closed', closed_by_role: 'buyer', resolution: 'Получих заместител' })
  assert.ok((await submit(db, ORDER, BUYER)), 'a new complaint is possible after the first is closed')
})

test('concurrent requests: exactly one wins (duplicate submit, double answer, close vs escalate)', async () => {
  const db = await boot()
  const dup = await Promise.allSettled([submit(db), submit(db), submit(db)])
  assert.equal(dup.filter(r => r.status === 'fulfilled').length, 1); assert.ok(dup.filter(r => r.status === 'rejected').every(r => /already_open/.test(r.reason.message)))
  const id = (await q(db, `select id from order_complaints`))[0].id
  const ans = await Promise.all([call(db, 'order_complaint_respond', id, OWNER, 'Първи отговор тук'), call(db, 'order_complaint_respond', id, OWNER, 'Втори отговор тук')])
  assert.equal(ans.filter(Boolean).length, 1, 'a double click answers once')
  const race = await Promise.all([call(db, 'order_complaint_close', id, BUYER, ''), call(db, 'order_complaint_escalate', id, BUYER, '')])
  assert.ok(race.some(Boolean), 'at least one transition wins')
  const ev = await events(db, id); assert.ok(!(ev.includes('buyer:escalated') && ev.indexOf('buyer:escalated') > ev.indexOf('buyer:closed') && ev.includes('buyer:closed')), 'nothing happens after the case is closed')
  assert.equal(ev.filter(e => e === 'buyer:closed').length, 1); assert.equal(ev.filter(e => e === 'buyer:escalated').length, 1 - (race[1] ? 0 : 1))
})

test('sweep: reminder once at 48 h, escalation once at 72 h (history + audit), admin decides only escalated cases', async () => {
  const db = await boot(); const id = await submit(db)
  const sweep = async h => (await q(db, `select public.order_complaints_sweep(now() + make_interval(hours => $1)) r`, [h]))[0].r
  assert.deepEqual(await sweep(47), { reminded: 0, escalated: 0 }); assert.deepEqual(await sweep(49), { reminded: 1, escalated: 0 }); assert.deepEqual(await sweep(60), { reminded: 0, escalated: 0 })
  assert.equal(await call(db, 'order_complaint_admin_decide', id, STAFF, 'operator', 'Преждевременно решение', true), false, 'not escalated yet')
  assert.deepEqual(await sweep(73), { reminded: 0, escalated: 1 }); assert.deepEqual(await sweep(90), { reminded: 0, escalated: 0 })
  assert.deepEqual(await events(db, id), ['buyer:submitted', 'system:reminded', 'system:escalated'])
  assert.equal((await q(db, `select escalated_by from order_complaints`))[0].escalated_by, 'system')
  assert.equal(await call(db, 'order_complaint_admin_decide', id, STAFF, 'operator', 'Окончателно решение', true), true)
  assert.equal((await q(db, `select status, closed_by_role from order_complaints`))[0].closed_by_role, 'admin')
  assert.ok((await q(db, `select 1 from audit_log where action = 'order_complaint.admin_close' and role = 'operator'`)).length === 1)
  // a seller answer in time stops the clock
  const id2 = await submit(db, ORDER2); await call(db, 'order_complaint_respond', id2, OWNER, 'Отговорено навреме'); assert.deepEqual(await sweep(100), { reminded: 0, escalated: 0 })
})

test('evidence: parties and staff only, max 8, closed refuses, access path and view are scoped, rows are read through RLS only by parties', async () => {
  const db = await boot(); const id = await submit(db)
  const add = (u, staff = false, n = 1) => call(db, 'order_complaint_evidence_add', id, u, staff, `${id}/f${n}-${u.slice(-2)}.png`, 'image/png', 1000, SHA)
  await assert.rejects(add(OTHER), /not_found/); assert.ok(await add(BUYER, false, 1)); assert.ok(await add(OWNER, false, 2)); assert.ok(await add(STAFF, true, 3))
  await assert.rejects(call(db, 'order_complaint_evidence_add', id, BUYER, false, `${id}/f1-c1.png`, 'image/png', 1000, SHA), /duplicate|unique/)
  for (let n = 4; n <= 8; n++) await add(BUYER, false, n)
  await assert.rejects(add(BUYER, false, 9), /limit_reached/)
  const [{ id: ev }] = await q(db, `select id from order_complaint_evidence limit 1`)
  assert.equal(typeof (await call(db, 'order_complaint_evidence_path', ev, BUYER, false)), 'string'); assert.equal(typeof (await call(db, 'order_complaint_evidence_path', ev, OWNER, false)), 'string')
  assert.equal(await call(db, 'order_complaint_evidence_path', ev, OTHER, false), null, 'IDOR: another user gets nothing'); assert.equal(typeof (await call(db, 'order_complaint_evidence_path', ev, OTHER, true)), 'string', 'staff may read')
  assert.equal(await call(db, 'order_complaint_view', id, OTHER, false), null); const v = await call(db, 'order_complaint_view', id, BUYER, false); assert.equal(v.role, 'buyer'); assert.equal(v.evidence.length, 8)
  assert.equal((await call(db, 'order_complaint_view', id, STAFF, true)).role, 'admin'); assert.ok(!JSON.stringify(v).includes('@'), 'no e-mail addresses in the read model')
  for (const [uid, n] of [[BUYER, 8], [OWNER, 8], [OTHER, 0]]) { await db.exec(`set role authenticated; set test.uid = '${uid}'`)
    assert.equal((await q(db, `select count(*)::int n from order_complaint_evidence`))[0].n, n, uid); assert.equal((await q(db, `select count(*)::int n from order_complaint_events`))[0].n > 0, n > 0, uid); await db.exec('reset role') }
  await call(db, 'order_complaint_close', id, BUYER, ''); await assert.rejects(add(BUYER, false, 20), /closed/)
  assert.equal((await q(db, `select count(*)::int n from order_complaint_events where action = 'evidence_added' and notified_at is null`))[0].n, 0, 'evidence uploads never queue e-mail')
})

test('notices: per-event and per-recipient dedupe, crash-safe retry, no duplicate mail, kinds accepted by the outbox, neutral Bulgarian text', async () => {
  const db = await boot(); const admin = fakeAdmin(db)
  await db.exec(`alter table legal_mail_outbox drop constraint legal_mail_outbox_kind_check; alter table legal_mail_outbox add constraint legal_mail_outbox_kind_check check (kind in ('complaint_response','order_complaint'))`)
  const id = await submit(db)
  assert.deepEqual(await oc.flushComplaintNotices(admin), { queued: 2, marked: 1 }); assert.deepEqual(await oc.flushComplaintNotices(admin), { queued: 0, marked: 0 }, 'second flush finds nothing')
  // crash between enqueue and mark: the event is un-marked again, the re-run enqueues the SAME dedupe keys => still 2 rows
  await db.exec(`update order_complaint_events set notified_at = null`); assert.deepEqual(await oc.flushComplaintNotices(admin), { queued: 2, marked: 1 })
  assert.equal((await q(db, `select count(*)::int n from legal_mail_outbox`))[0].n, 2)
  await call(db, 'order_complaint_respond', id, OWNER, 'Ще изпратим заместител'); await oc.flushComplaintNotices(admin)
  await call(db, 'order_complaint_escalate', id, BUYER, 'Не съм доволен'); await oc.flushComplaintNotices(admin)
  await call(db, 'order_complaint_admin_decide', id, STAFF, 'operator', 'Решение на администратор', true); await oc.flushComplaintNotices(admin)
  const rows = await q(db, `select to_email, subject, body, dedupe_key from legal_mail_outbox order by created_at, dedupe_key`)
  const to = a => rows.filter(r => r.subject.includes(a)).map(r => r.to_email).sort()
  assert.deepEqual(to('Отговор по твоята'), ['buyer@example.test']); assert.deepEqual(to('насочена към администратор'), ['buyer@example.test', 'seller@example.test'])
  assert.deepEqual(to('Решение на администратор'), ['buyer@example.test', 'seller@example.test'])
  assert.ok(rows.every(r => /^ocev:[0-9a-f-]{36}:(buyer|seller)$/.test(r.dedupe_key)) && new Set(rows.map(r => r.dedupe_key)).size === rows.length)
  assert.ok(rows.every(r => r.subject.length < 200 && r.body.length < 5000 && /поръчка [0-9a-f]{8}/i.test(r.body)))
  assert.ok(!rows.some(r => /ще получиш (парите|възстановяване)|гарантира/i.test(r.body)), 'no promise of a legal outcome')
  const id3 = await submit(db, ORDER2); await oc.flushComplaintNotices(admin); await q(db, `select public.order_complaints_sweep(now() + interval '49 hours')`); await oc.flushComplaintNotices(admin)
  assert.deepEqual((await q(db, `select to_email from legal_mail_outbox where subject like 'Напомняне%'`)).map(r => r.to_email), ['seller@example.test'], 'the 48 h reminder goes to the seller only, once'); void id3
  const n = (await q(db, `select count(*)::int n from legal_mail_outbox`))[0].n; await oc.flushComplaintNotices(admin); assert.equal((await q(db, `select count(*)::int n from legal_mail_outbox`))[0].n, n)
  // a missing address never blocks the queue
  await db.exec(`update auth.users set email = null where id = '${OWNER}'`); await call(db, 'order_complaint_close', id3, BUYER, 'ok'); assert.deepEqual(await oc.flushComplaintNotices(admin), { queued: 0, marked: 1 })
})

test('pure helpers: validation, content sniffing, notice matrix and the Resend Free daily budget', () => {
  const ok = { order_id: ORDER, category: 'defect', body: 'Артикулът е с дефект' }
  assert.ok(oc.parseSubmit(ok)); for (const bad of [null, {}, { ...ok, order_id: 'x' }, { ...ok, category: 'refund' }, { ...ok, body: 'кратко' }, { ...ok, body: 'x'.repeat(3001) }, { ...ok, body: 5 }]) assert.equal(oc.parseSubmit(bad), null)
  const pad = a => Uint8Array.from([...a, ...new Array(20).fill(0)])
  assert.equal(oc.sniffEvidence(pad([0x89, 0x50, 0x4e, 0x47])).mime, 'image/png'); assert.equal(oc.sniffEvidence(pad([0xff, 0xd8, 0xff])).ext, 'jpg'); assert.equal(oc.sniffEvidence(pad([0x25, 0x50, 0x44, 0x46, 0x2d])).mime, 'application/pdf')
  assert.equal(oc.sniffEvidence(Uint8Array.from([...Buffer.from('RIFF'), 0, 0, 0, 0, ...Buffer.from('WEBP')])).mime, 'image/webp')
  assert.equal(oc.sniffEvidence(pad([0x4d, 0x5a])), null, 'an .exe is refused whatever its name or declared type'); assert.equal(oc.sniffEvidence(Uint8Array.from([1, 2, 3])), null); assert.equal(oc.sniffEvidence(new Uint8Array(5 * 1024 * 1024 + 1)), null)
  const n = a => ({ event_id: 'e', complaint_id: 'c', action: a, actor_role: 'buyer', note: null, order_id: ORDER, buyer_email: 'b@x', seller_email: 's@x' })
  assert.deepEqual(['submitted', 'responded', 'reminded', 'escalated', 'admin_decision', 'closed', 'evidence_added'].map(a => oc.noticesFor(n(a)).map(m => m.party).join('+')), ['buyer+seller', 'buyer', 'seller', 'buyer+seller', 'buyer+seller', 'seller', ''])
  assert.deepEqual(oc.noticesFor({ ...n('closed'), actor_role: 'admin' }), [])
  assert.equal(delivery.mailBudget(0, 10, {}), 10); assert.equal(delivery.mailBudget(35, 10, {}), 5); assert.equal(delivery.mailBudget(40, 10, {}), 0); assert.equal(delivery.mailBudget(100, 10, {}), 0)
  assert.equal(delivery.mailBudget(0, 10, { PRINTINGBG_MAIL_DAILY_CAP: '3' }), 3); assert.equal(delivery.mailBudget(0, 10, { PRINTINGBG_MAIL_DAILY_CAP: 'abc' }), 10); assert.equal(delivery.mailBudget(0, 10, { PRINTINGBG_MAIL_DAILY_CAP: '0' }), 0)
})

test('routes and UI: gated by availability first (404 while off), identity only from the session, cron protected and flagged, private evidence, admin queue is staff-only', () => {
  const routes = ['src/app/api/order-complaints/route.ts', 'src/app/api/order-complaints/[id]/route.ts', 'src/app/api/order-complaints/[id]/respond/route.ts', 'src/app/api/order-complaints/[id]/close/route.ts',
    'src/app/api/order-complaints/[id]/escalate/route.ts', 'src/app/api/order-complaints/[id]/evidence/route.ts', 'src/app/api/order-complaints/evidence/[evidenceId]/route.ts', 'src/app/api/admin/order-complaints/[id]/decide/route.ts']
  for (const r of routes) { const s = F(r); assert.ok(s.indexOf('complaintGate()') > 0 && s.indexOf('complaintGate()') < s.indexOf('request') + 400 || s.includes('await complaintGate()'), r)
    assert.ok(!/body\??\.\s*(user|buyer|actor|owner)/i.test(s) && !/p_(buyer|actor|user): (b|body)/.test(s), r + ' takes no identity from the request') }
  const gate = F('src/lib/foundation/order-complaints-api.ts'); assert.ok(gate.indexOf('await complaintsAvailable()') >= 0 && gate.indexOf('await complaintsAvailable()') < gate.indexOf('await getCurrentUserAndRole()'), 'availability check precedes authentication')
  const availability = F('src/lib/foundation/complaint-availability.ts')
  assert.ok(availability.includes("PRINTINGBG_COMPLAINTS_UI === 'on'") && availability.includes("ruleEnabled('order_complaints')"))
  assert.ok(F('src/lib/foundation/rules.ts').includes("'order_complaints'"))
  assert.ok(F('src/app/api/admin/order-complaints/[id]/decide/route.ts').includes('!g.staff'))
  const ev = F('src/app/api/order-complaints/[id]/evidence/route.ts'); assert.ok(ev.includes('sniffEvidence') && ev.includes("'order-complaint-evidence'") && ev.includes('storage.from(BUCKET).remove'))
  assert.ok(ev.indexOf('order_complaint_view') < ev.indexOf('upload('), 'the party check happens before any byte is stored')
  const dl = F('src/app/api/order-complaints/evidence/[evidenceId]/route.ts'); assert.ok(dl.includes('createSignedUrl(path, 60)') && !dl.includes('getPublicUrl'))
  const cron = F('src/app/api/cron/order-complaints/route.ts'); assert.ok(cron.includes('cronGate(request') && cron.includes("PRINTINGBG_ORDER_COMPLAINTS === 'true'") && cron.includes("ruleEnabled('order_complaints')"))
  assert.ok(JSON.parse(F('vercel.json')).crons.some(c => c.path === '/api/cron/order-complaints'))
  assert.ok(F('src/components/complaints/OrderComplaintSection.tsx').includes('await complaintsAvailable()') && F('src/components/complaints/OrderComplaintSection.tsx').includes('return null'))
  for (const [f, party] of [['src/app/dashboard/my-orders/page.tsx', 'buyer'], ['src/app/dashboard/orders/page.tsx', 'seller']]) assert.ok(F(f).includes(`<OrderComplaintSection orderId={order.id} party="${party}" />`), f)
  assert.ok(F('src/app/admin/order-complaints/page.tsx').includes("hasMinRole(role, 'operator')") && F('src/components/dashboard/navigation.ts').includes('/admin/order-complaints'))
  assert.ok(F('src/lib/foundation/legal-mail.ts').includes('legal_mail_claim') && F('src/lib/foundation/legal-mail.ts').includes("'order_complaint'"))
})

test('rollback restores the 005k-01 functions and archives the history/evidence tables (data kept)', async () => {
  const db = await boot(); const id = await submit(db); await call(db, 'order_complaint_evidence_add', id, BUYER, false, `${id}/a.png`, 'image/png', 1000, SHA)
  const before = (await q(db, `select prosrc from pg_proc where proname = 'order_complaints_sweep'`))[0].prosrc
  await db.exec(F('supabase/production/005k-02-rollback.sql'))
  const after = (await q(db, `select prosrc from pg_proc where proname = 'order_complaints_sweep'`))[0].prosrc
  assert.notEqual(before, after); assert.ok(!after.includes('order_complaint_log'))
  assert.equal((await q(db, `select count(*)::int n from rollback_archive_d51.order_complaint_evidence`))[0].n, 1); assert.equal((await q(db, `select count(*)::int n from rollback_archive_d51.order_complaint_events`))[0].n, 2)
  assert.equal((await q(db, `select count(*)::int n from pg_proc where proname in ('order_complaint_view','order_complaint_close','order_complaint_log')`))[0].n, 0)
  assert.equal((await q(db, `select count(*)::int n from order_complaints`))[0].n, 1, 'the complaints themselves are untouched')
  assert.ok(existsSync(new URL('../supabase/production/005k-02-rollback.sql', import.meta.url)))
})
