import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import ts from 'typescript'
import { PGlite } from '@electric-sql/pglite'

// D51.1 + D52 on real PostgreSQL (PGlite): the legal-mail claim/budget, the run-log tasks, the health counters and the producer verification automation
// (30-day window from the official notification, reminders, hybrid Stripe + review, queue, history). Nothing here touches Production or sends mail.
const require = createRequire(import.meta.url)
const F = n => readFileSync(new URL('../' + n, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const load = (file, modules = {}) => {
  const code = ts.transpileModule(F('src/lib/' + file + '.ts'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText
  const exports = {}; new Function('exports', 'require', 'process', code)(exports, n => (n in modules ? modules[n] : require(n)), process); return exports
}
const delivery = load('email-delivery'), budget = load('email-budget', { '@/lib/email-delivery': delivery }), legalMail = load('foundation/legal-mail', { '@/lib/email': {}, '@/lib/email-delivery': delivery, '@/lib/email-budget': budget })
const sv = load('foundation/seller-verification', { '@/lib/foundation/legal-mail': legalMail, '@/lib/foundation/rules': { ruleConfig: async () => ({}) } })
const health = load('billing/health', { '@/lib/service-mail-ready': load('service-mail-ready') })
const SHOP = '00000000-0000-0000-0000-0000000000a1', SHOP2 = '00000000-0000-0000-0000-0000000000a2', OWNER = '00000000-0000-0000-0000-0000000000b1', OWNER2 = '00000000-0000-0000-0000-0000000000b2', STAFF = '00000000-0000-0000-0000-0000000000f1'
const q = async (db, s, p) => (await db.query(s, p)).rows
const DAY = 86400_000

async function boot() {
  const db = new PGlite()
  await db.exec(`create role anon; create role authenticated; create role service_role;
    create schema auth; create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create table auth.users(id uuid primary key, email text);
    insert into auth.users values ('${OWNER}','seller@example.test'), ('${OWNER2}','seller2@example.test');
    create table public.shops(id uuid primary key, owner_id uuid, name text, plan text default 'free');
    insert into shops values ('${SHOP}','${OWNER}','Магазин 1'), ('${SHOP2}','${OWNER2}','Магазин 2');
    create table public.listings(id uuid primary key default gen_random_uuid(), shop_id uuid, is_active boolean default true);
    insert into listings(shop_id) values ('${SHOP}'), ('${SHOP2}');
    create table public.orders(id uuid primary key, buyer_id uuid, shop_id uuid, status text);
    create table public.legal_rules(key text primary key, enabled boolean not null default false, config jsonb not null default '{}', description text not null, updated_at timestamptz default now(), updated_by uuid);
    insert into legal_rules(key, description, config) values ('terms_notice', 'x', '{"min_notice_days": 15}');
    create table public.audit_log(id serial primary key, actor uuid, role text, action text, entity_id text);
    create function public.audit_record(p_actor uuid, p_role text, p_action text, p_entity_type text, p_entity_id text, p_outcome text default 'ok', p_metadata jsonb default '{}') returns bigint language plpgsql as $$ begin insert into public.audit_log(actor, role, action, entity_id) values (p_actor, p_role, p_action, p_entity_id); return 1; end $$;
    create function public.is_shop_owner(p_shop uuid) returns boolean language sql stable security definer as $$ select exists (select 1 from public.shops s where s.id = p_shop and s.owner_id = auth.uid()) $$;
    create function public.plan_transition_apply(uuid) returns integer language sql as $$ select 0 $$;
    create table public.seller_profiles(shop_id uuid primary key references shops(id), seller_type text not null default 'unset', verification_status text not null default 'unconfirmed', verification_reason text,
      stripe_state text not null default 'not_connected', stripe_type_review boolean not null default false);
    insert into seller_profiles(shop_id) values ('${SHOP}'), ('${SHOP2}');
    create function public.seller_set_verification(p_shop uuid, p_status text, p_reason text, p_actor uuid, p_role text) returns void language plpgsql as $$ begin
      update public.seller_profiles set verification_status = p_status, verification_reason = p_reason where shop_id = p_shop; perform public.audit_record(p_actor, p_role, 'seller.verification', 'shop', p_shop::text); end $$;
    create table public.billing_cron_runs(task text primary key check (task in ('reconcile')));
    create table public.legal_mail_outbox(id uuid primary key default gen_random_uuid(), dedupe_key text not null unique, kind text not null check (kind in ('complaint_response')), to_email text not null, subject text not null, body text not null,
      state text not null default 'pending', attempts int not null default 0, hold_until timestamptz, sent_at timestamptz, created_at timestamptz not null default now());
    create function public.legal_mail_enqueue(p_dedupe text, p_kind text, p_to text, p_subject text, p_body text) returns uuid language plpgsql security definer as $$ declare i uuid; begin
      insert into public.legal_mail_outbox(dedupe_key, kind, to_email, subject, body) values (p_dedupe, p_kind, p_to, p_subject, p_body) on conflict (dedupe_key) do nothing returning id into i;
      if i is null then select id into i from public.legal_mail_outbox where dedupe_key = p_dedupe; end if; return i; end $$;`)
  const k1 = F('supabase/production/005k-01-d49-business-decisions.sql'); await db.exec(k1.slice(k1.indexOf('-- ===== B3 / B4')).replace(/^commit;\s*$/m, ''))
  await db.exec(F('supabase/production/005k-02-order-complaints-system.sql'))
  const k3 = F('supabase/production/005k-03-verification-mail-claim-health.sql'); await db.exec(k3); await db.exec(k3)
  const k4 = F('supabase/production/005k-04-email-delivery-and-budget.sql'); await db.exec(k4); await db.exec(k4)
  await db.exec(`grant usage on schema auth to authenticated, anon; grant usage on schema public to authenticated, anon, service_role; grant select on public.shops to authenticated`)
  return db
}
const start = (db, shop = SHOP, days = 30) => q(db, `select public.seller_verification_start($1, $2, 'super_admin', $3) id`, [shop, STAFF, days]).then(r => r[0].id)
const sweepFull = async (db, offsetDays, basis = 'sent') => (await q(db, `select public.seller_verification_sweep(now() + make_interval(secs => $1), array[15,7,1], $2) r`, [offsetDays * 86400, basis]))[0].r
const sweep = async (db, offsetDays) => { const { started, ...r } = await sweepFull(db, offsetDays); return r }
// The mail side of the notice: the app flushes the event into the outbox (event.notified_at) and the worker moves the row on. `ship` simulates that, then lets the sweep start the clock.
const ship = async (db, id, state = 'sent') => {
  const e = (await q(db, `select notice_event_id e from seller_verification_cases where id = $1`, [id]))[0].e
  await db.exec(`update seller_verification_events set notified_at = now() where id = '${e}'`)
  if (state !== 'none') await q(db, `insert into legal_mail_outbox(dedupe_key, kind, to_email, subject, body, state, sent_at) values ('svev:' || $1::text, 'complaint_response', 'seller@example.test', 's', 'b', $2, case when $2 = 'sent' then now() end)`, [e, state === 'delivered' ? 'sent' : state])
  if (state === 'delivered') await q(db, `select public.legal_mail_mark_delivery('svev:' || $1::text, true)`, [e])
  await sweepFull(db, 0)
}
const events = async (db, id) => (await q(db, `select actor_role || ':' || action a from seller_verification_events where case_id = $1 order by created_at, id`, [id])).map(e => e.a)
const fingerprint = async db => (await q(db, `select (select md5(string_agg(s::text, ',' order by id)) from shops s) s, (select md5(string_agg(l::text, ',' order by id)) from listings l) l, (select md5(string_agg(p::text, ',' order by shop_id)) from seller_profiles p) p`))[0]

// ===== D58: Resend webhook, delivery history, notice states, unified e-mail budget, durable direct queue. PGlite only: no Production, no provider, no real mail.
import { createHmac } from 'node:crypto'
const hook = load('email-webhook')
const SECRET = 'whsec_' + Buffer.from('0123456789abcdef0123456789abcdef').toString('base64')
const sign = (id, ts, body, secret = SECRET) => 'v1,' + createHmac('sha256', Buffer.from(secret.slice(6), 'base64')).update(`${id}.${ts}.${body}`).digest('base64')
const nowS = () => Math.floor(Date.now() / 1000)
let n = 0
const ev = (db, type, msg, extra = {}) => q(db, `select public.email_event_apply($1, $2, $3, coalesce($4::timestamptz, now()), $5, $6) r`, [extra.svix ?? 'msg_' + ++n, type, msg, extra.at ?? null, extra.bounce ?? null, extra.sub ?? null]).then(r => r[0].r)
const outbox = async (db, key = 'k' + ++n) => (await q(db, `insert into legal_mail_outbox(dedupe_key, kind, to_email, subject, body, state, sent_at) values ($1, 'complaint_response', 'x@example.test', 's', 'b', 'sent', now()) returning id`, [key]))[0].id
const row = async (db, id) => (await q(db, `select delivery_state, delivery_conflict, delivered_at is not null d from legal_mail_outbox where id = $1`, [id]))[0]
// a PostgREST-like adapter over PGlite so the TypeScript budget/queue code runs against the real SQL functions
const adapter = db => ({ rpc: (name, args = {}) => {
  const keys = Object.keys(args), p = Promise.resolve().then(async () => {
    const r = await db.query(`select * from public.${name}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')})`, keys.map(k => args[k]))
    const one = r.rows.length === 1 && Object.keys(r.rows[0]).length === 1 && Object.keys(r.rows[0])[0] === name
    return { data: one ? Object.values(r.rows[0])[0] : r.rows, error: null }
  }).catch(e => ({ data: null, error: { message: e.message } }))
  return Object.assign(p, { throwOnError: () => p.then(x => { if (x.error) throw new Error(x.error.message); return x }) })
} })

test('signature: raw-body HMAC (Svix), constant-time, replay window, several signatures, bad inputs', () => {
  const body = '{"type":"email.delivered","data":{"email_id":"e1"}}', ts = String(nowS()), h = (over = {}) => ({ id: 'msg_1', timestamp: ts, signature: sign('msg_1', ts, body), ...over })
  assert.deepEqual(hook.verifySvixSignature(body, h(), SECRET), { ok: true })
  assert.deepEqual(hook.verifySvixSignature(body, h({ signature: 'v1,AAAA ' + sign('msg_1', ts, body) }), SECRET), { ok: true }, 'any of several signatures')
  assert.equal(hook.verifySvixSignature(body + ' ', h(), SECRET).reason, 'bad_signature', 'a changed (re-serialised) body fails')
  assert.equal(hook.verifySvixSignature(body, h({ id: 'msg_2' }), SECRET).reason, 'bad_signature', 'the id is signed too')
  assert.equal(hook.verifySvixSignature(body, h({ signature: sign('msg_1', ts, body, 'whsec_' + Buffer.from('another-secret-another-secret!!').toString('base64')) }), SECRET).reason, 'bad_signature')
  assert.equal(hook.verifySvixSignature(body, h({ signature: 'v2,' + sign('msg_1', ts, body).slice(3) }), SECRET).reason, 'bad_signature', 'unknown version')
  const old = String(nowS() - 3600); assert.equal(hook.verifySvixSignature(body, { id: 'msg_1', timestamp: old, signature: sign('msg_1', old, body) }, SECRET).reason, 'stale', 'replay of an old delivery')
  const future = String(nowS() + 3600); assert.equal(hook.verifySvixSignature(body, { id: 'msg_1', timestamp: future, signature: sign('msg_1', future, body) }, SECRET).reason, 'stale')
  assert.equal(hook.verifySvixSignature(body, h({ timestamp: 'abc' }), SECRET).reason, 'bad_timestamp')
  assert.equal(hook.verifySvixSignature(body, h({ signature: null }), SECRET).reason, 'missing_header')
  assert.equal(hook.verifySvixSignature(body, h(), 'whsec_AAAA').reason, 'bad_secret')
})

test('payload: only the delivery facts are read; other events are ignored; broken payloads are refused; no address or subject is kept', () => {
  const p = hook.parseResendEvent(JSON.stringify({ type: 'email.bounced', created_at: '2026-12-17T10:00:00Z', data: { email_id: 'abc-1', to: ['secret@example.test'], subject: 'Тайна тема', from: 'a@b.test', bounce: { type: 'Permanent', subType: 'Suppressed', message: 'long text with secret@example.test' } } }))
  assert.deepEqual(p, { type: 'email.bounced', messageId: 'abc-1', occurredAt: '2026-12-17T10:00:00.000Z', bounceType: 'Permanent', bounceSubtype: 'Suppressed' })
  assert.ok(!JSON.stringify(p).includes('example.test') && !JSON.stringify(p).includes('Тайна'))
  for (const t of ['email.opened', 'email.clicked', 'email.received', 'email.scheduled', 'contact.created']) assert.equal(hook.parseResendEvent(JSON.stringify({ type: t, data: { email_id: 'x' } })), 'ignored')
  for (const bad of ['not json', '[]', 'null', '{"type":5}', '{"type":"email.sent","data":{}}', '{"type":"email.sent","data":{"email_id":"' + 'x'.repeat(300) + '"}}']) assert.equal(hook.parseResendEvent(bad), null, bad.slice(0, 30))
  assert.equal(hook.parseResendEvent('{"type":"email.sent","created_at":"junk","data":{"email_id":"e"}}').messageId, 'e', 'a bad time falls back to now')
})

test('delivery history: duplicates, out-of-order events, orphans linked later, contradictions kept and flagged', async () => {
  const db = await boot(), id = await outbox(db); await q(db, `select public.legal_mail_set_provider_id($1, 'em_1')`, [id])
  assert.equal(await ev(db, 'email.sent', 'em_1', { svix: 'a1' }), 'applied'); assert.equal(await ev(db, 'email.sent', 'em_1', { svix: 'a1' }), 'duplicate', 'same svix id: idempotent')
  assert.equal(await ev(db, 'email.opened', 'em_1'), 'ignored')
  assert.equal(await ev(db, 'email.delivered', 'em_1', { at: '2026-12-17T10:00:05Z' }), 'applied'); let r = await row(db, id); assert.deepEqual([r.delivery_state, r.d, r.delivery_conflict], ['delivered', true, false])
  assert.equal(await ev(db, 'email.delivery_delayed', 'em_1'), 'history_only', 'a late "delayed" does not move a delivered mail back'); assert.equal((await row(db, id)).delivery_state, 'delivered')
  assert.equal(await ev(db, 'email.bounced', 'em_1', { bounce: 'Permanent', sub: 'General' }), 'conflict'); r = await row(db, id); assert.deepEqual([r.delivery_state, r.delivery_conflict], ['bounced', true], 'bounce after delivered: the worse state wins, flagged')
  assert.equal((await q(db, `select count(*)::int n from email_provider_events where provider_message_id = 'em_1'`))[0].n, 4, 'every distinct event stays in the history (duplicate and ignored ones do not)')
  const id2 = await outbox(db); await q(db, `select public.legal_mail_set_provider_id($1, 'em_2')`, [id2]); await ev(db, 'email.bounced', 'em_2'); assert.equal(await ev(db, 'email.delivered', 'em_2'), 'conflict'); assert.equal((await row(db, id2)).delivery_conflict, true)
  assert.equal(await ev(db, 'email.delivered', 'em_3', { at: '2026-12-17T10:00:09Z', svix: 'o2' }), 'orphan'); assert.equal(await ev(db, 'email.sent', 'em_3', { at: '2026-12-17T10:00:01Z', svix: 'o1' }), 'orphan')
  const id3 = await outbox(db); assert.equal((await q(db, `select public.legal_mail_set_provider_id($1, 'em_3') n`, [id3]))[0].n, 2)
  r = await row(db, id3); assert.deepEqual([r.delivery_state, r.d], ['delivered', true]); assert.equal((await q(db, `select count(*)::int n from email_provider_events where outbox_id = $1`, [id3]))[0].n, 2)
  assert.equal((await q(db, `select public.legal_mail_set_provider_id($1, 'em_other') n`, [id3]))[0].n, 0, 'the id is linked once')
  await assert.rejects(ev(db, 'email.sent', 'x'.repeat(250)), /invalid_event/)
  await db.exec(`set role authenticated; set test.uid = '${OWNER}'`); await assert.rejects(q(db, `select * from email_provider_events`), /permission denied/); await assert.rejects(q(db, `select public.email_event_apply('z','email.sent','m',now(),null,null)`), /permission denied/)
  await assert.rejects(q(db, `select public.email_budget_reserve('x','critical',1,now())`), /permission denied/); await assert.rejects(q(db, `select * from email_direct_queue`), /permission denied/)
})

test('notice states: queued/sent/delayed/delivered/bounced/failed; an undelivered notice never starts the clock or causes overdue; a bounce after the start flags the case without penalty', async () => {
  const st = async (db, id) => (await q(db, `select notice_state, notified_at is not null started, overdue_at is not null overdue, notice_conflict_at is not null conflict, reasons, status from seller_verification_cases where id = $1`, [id]))[0]
  const provider = async (db, id, msg) => { const o = (await q(db, `select o.id from legal_mail_outbox o join seller_verification_cases c on o.dedupe_key = 'svev:' || c.notice_event_id::text where c.id = $1`, [id]))[0].id; await q(db, `select public.legal_mail_set_provider_id($1, $2)`, [o, msg]) }
  let db = await boot(), id = await start(db); await ship(db, id, 'pending'); assert.equal((await st(db, id)).notice_state, 'queued')
  await db.exec(`update legal_mail_outbox set state = 'sent', sent_at = now()`); await provider(db, id, 'em_a'); await ev(db, 'email.delivery_delayed', 'em_a'); await sweepFull(db, 0, 'delivered'); let c = await st(db, id); assert.deepEqual([c.notice_state, c.started], ['delayed', false], 'delayed: not delivered, no clock on the recommended basis')
  await ev(db, 'email.bounced', 'em_a', { bounce: 'Permanent' }); await sweepFull(db, 0); c = await st(db, id); assert.deepEqual([c.notice_state, c.started, c.overdue], ['bounced', false, false]); assert.ok(c.reasons.includes('notice_failed'))
  assert.equal((await sweepFull(db, 90)).overdue, 0, 'a bounced notice can never make a case overdue'); assert.equal((await st(db, id)).overdue, false)
  await q(db, `select public.seller_verification_decide($1, $2, 'operator', 'resend_notice', 'Повторно изпращане след bounce')`, [id, STAFF]); await assert.rejects(q(db, `select public.seller_verification_decide($1, $2, 'operator', 'resend_notice', 'Повторно изпращане още веднъж')`, [id, STAFF]), /notice_not_failed/, 'one re-send per failure: no duplicates')
  assert.equal((await q(db, `select count(*)::int n from seller_verification_events where action = 'notified'`))[0].n, 2)
  db = await boot(); id = await start(db); await ship(db, id, 'sent'); await provider(db, id, 'em_b'); await ev(db, 'email.delivered', 'em_b', { at: '2026-12-17T08:00:00Z' }); await sweepFull(db, 0, 'delivered'); c = await st(db, id); assert.deepEqual([c.notice_state, c.started], ['delivered', true])
  assert.equal((await q(db, `select (deadline_at - notified_at) = interval '30 days' ok from seller_verification_cases where id = $1`, [id]))[0].ok, true)
  db = await boot(); id = await start(db); await ship(db, id, 'sent'); await provider(db, id, 'em_c'); await ev(db, 'email.delivered', 'em_c'); await sweepFull(db, 0, 'delivered'); await ev(db, 'email.bounced', 'em_c', { bounce: 'Permanent' })
  await sweepFull(db, 1, 'delivered'); c = await st(db, id); assert.deepEqual([c.started, c.conflict, c.overdue], [true, true, false]); assert.ok(c.reasons.includes('notice_conflict')); assert.equal(c.status, 'needs_review')
  const r = await sweepFull(db, 45, 'delivered'); assert.equal(r.overdue, 0, 'no overdue while the delivery is contradictory'); assert.equal(r.reminded, 0); assert.equal((await st(db, id)).overdue, false)
  const hist = await events(db, id); assert.ok(hist.includes('system:clock_started') && hist.includes('system:notice_conflict')); assert.equal(hist.filter(a => a === 'system:notice_conflict').length, 1, 'flagged once')
  await assert.rejects(q(db, `select public.seller_verification_decide($1, $2, 'operator', 'resolve_notice_conflict', 'късо')`, [id, STAFF]), /note_required/)
  await q(db, `select public.seller_verification_decide($1, $2, 'operator', 'resolve_notice_conflict', 'Прегледано от администратор: адресът е верен')`, [id, STAFF]); assert.ok((await events(db, id)).includes('admin:notice_conflict_resolved'))
  await assert.rejects(q(db, `select public.seller_verification_decide($1, $2, 'operator', 'resolve_notice_conflict', 'Втори път без конфликт')`, [id, STAFF]), /no_conflict/)
  const fp = await fingerprint(db); await sweepFull(db, 60, 'delivered'); assert.deepEqual(await fingerprint(db), fp, 'no shop, listing or profile changes from any delivery event')
})

test('unified budget: atomic reservations, daily + monthly limits, priorities, release/expiry, external allowance, concurrency', async () => {
  const db = await boot(), res = (p = 'critical', u = 1, now = null) => q(db, `select * from public.email_budget_reserve('t', $1, $2, coalesce($3::timestamptz, now()))`, [p, u, now]).then(r => r[0])
  await db.exec(`update email_budget_settings set daily_limit = 20, monthly_limit = 100, external_daily = 0, external_monthly = 0`)
  const all = await Promise.all(Array.from({ length: 30 }, () => res('critical'))); assert.equal(all.filter(r => r.ok).length, 20, 'concurrent callers share ONE daily budget: exactly 20 of 30 pass')
  const denied = all.find(r => !r.ok); assert.equal(denied.reason, 'daily_quota'); assert.ok(new Date(denied.retry_at) > new Date(), 'retry at the start of the next UTC day')
  assert.equal((await q(db, `select public.email_budget_release($1) r`, [all.find(r => r.ok).id]))[0].r, true); assert.equal((await res('critical')).ok, true, 'a released unit is free again'); assert.equal((await res('critical')).ok, false)
  assert.equal((await q(db, `select public.email_budget_commit($1, 'em_x') r`, [(await q(db, `select id from email_budget_ledger where state = 'reserved' limit 1`))[0].id]))[0].r, true)
  await db.exec(`delete from email_budget_ledger`); await db.exec(`insert into email_budget_ledger(source, priority, units, state, reserved_until) values ('seed','critical', 10, 'sent', now())`)
  assert.equal((await res('bulk')).ok, false, 'bulk is refused at 50%'); assert.equal((await res('normal')).ok, true); await db.exec(`insert into email_budget_ledger(source, priority, units, state, reserved_until) values ('seed','critical', 4, 'sent', now())`)
  assert.equal((await res('normal')).ok, false, 'normal stops at 75%'); for (let i = 0; i < 3; i++) assert.equal((await res('high')).ok, true); assert.equal((await res('high')).ok, false, 'high stops at 90% (18 of 20)'); assert.equal((await res('critical')).ok, true, 'critical may still use the rest'); assert.equal((await res('critical')).ok, true)
  assert.equal((await res('critical')).ok, false, 'never over the limit')
  await db.exec(`delete from email_budget_ledger; update email_budget_settings set daily_limit = 2`); const a = await res('critical'), b = await res('critical'); assert.deepEqual([a.ok, b.ok, (await res('critical')).ok], [true, true, false])
  const later = new Date(Date.now() + 11 * 60_000).toISOString(); assert.equal((await res('critical', 1, later)).ok, false, 'D59: an unconfirmed reservation stays COUNTED (the provider may have accepted the mail): conservative')
  const rec = (await q(db, `select public.email_budget_reconcile(now() + interval '25 hours') r`))[0].r; assert.equal(rec.expired, 2, 'reconcile closes reservations older than 24 h'); assert.equal((await q(db, `select count(*)::int n from email_budget_ledger where state = 'expired'`))[0].n, 2)
  await db.exec(`delete from email_budget_ledger; update email_budget_settings set daily_limit = 100, monthly_limit = 10, external_monthly = 2`); let ok = 0; for (let i = 0; i < 12; i++) if ((await res('critical')).ok) ok++; assert.equal(ok, 8, 'monthly 10 minus 2 reserved for senders the app cannot see')
  assert.equal((await res('critical')).reason, 'monthly_quota'); assert.equal((await q(db, `select public.email_budget_status() s`))[0].s.monthly_used, 8)
})

test('budget in TypeScript: reserve -> send -> commit; failure releases; quota -> MailDeferred; off = legacy; outage fails closed; no duplicates', async () => {
  const db = await boot(), a = adapter(db); await db.exec(`update email_budget_settings set daily_limit = 3, external_daily = 0`)
  const send = async () => ({ data: { id: 'em_' + ++n }, error: null }); const idOf = r => r.data.id
  delete process.env.PRINTINGBG_EMAIL_BUDGET; let calls = 0; await budget.sendWithBudget({ source: 's', priority: 'critical', db: a }, async () => { calls++; return send() }, idOf); assert.equal(calls, 1); assert.equal((await q(db, `select count(*)::int n from email_budget_ledger`))[0].n, 0, 'flag off: nothing reserved (legacy behaviour)')
  process.env.PRINTINGBG_EMAIL_BUDGET = 'on'
  try {
    const r = await budget.sendWithBudget({ source: 's', priority: 'critical', db: a }, send, idOf); assert.ok(r.data.id); assert.deepEqual((await q(db, `select state, provider_message_id is not null p from email_budget_ledger`))[0], { state: 'sent', p: true })
    await assert.rejects(budget.sendWithBudget({ source: 's', priority: 'critical', db: a }, async () => { throw new Error('provider down') }, idOf), /provider down/); assert.equal((await q(db, `select count(*)::int n from email_budget_ledger where state = 'released'`))[0].n, 1, 'a failed send gives the unit back')
    await budget.sendWithBudget({ source: 's', priority: 'critical', db: a }, send, idOf); await budget.sendWithBudget({ source: 's', priority: 'critical', db: a }, send, idOf)
    let sent = 0; await assert.rejects(budget.sendWithBudget({ source: 's', priority: 'critical', db: a }, async () => { sent++; return send() }, idOf), e => e instanceof delivery.MailDeferred && e.until > new Date()); assert.equal(sent, 0, 'over the limit: the provider is never called')
    const broken = { rpc: () => Promise.resolve({ data: null, error: { message: 'relation missing' } }) }
    let ran = 0; await assert.rejects(budget.sendWithBudget({ source: 's', priority: 'critical', db: broken }, async () => { ran++; return send() }, idOf), e => e instanceof delivery.MailDeferred && e.until > new Date()); assert.equal(ran, 0, 'D59: flag ON + budget unavailable = FAIL CLOSED: nothing is sent, the caller holds the mail')
  } finally { delete process.env.PRINTINGBG_EMAIL_BUDGET }
})

test('direct queue: important mails survive a quota stop, are sent once, back off, fail for good after 6 attempts; payload is erased after sending', async () => {
  const db = await boot(), a = adapter(db), P = { from: 'f@example.test', to: 'buyer@example.test', subject: 'Поръчка', html: '<p>x</p>' }
  const id = await q(db, `select public.email_direct_enqueue('order_confirmation_buyer', 'critical', $1::jsonb, now()) i`, [JSON.stringify(P)]).then(r => r[0].i); assert.equal((await q(db, `select public.email_direct_enqueue('order_confirmation_buyer', 'critical', $1::jsonb, now()) i`, [JSON.stringify(P)]))[0].i, id, 'the same pending mail is not queued twice')
  const claim = () => q(db, `select * from public.email_direct_claim(10)`); assert.equal((await claim()).length, 1); assert.equal((await claim()).length, 0, 'leased once: a second worker gets nothing')
  await db.exec(`update email_direct_queue set claimed_until = now() - interval '1 minute'`); assert.equal((await claim()).length, 1, 'a crashed worker lease expires')
  await db.exec(`update email_direct_queue set claimed_until = null`)
  process.env.PRINTINGBG_EMAIL_BUDGET = 'on'
  try {
    await db.exec(`update email_budget_settings set daily_limit = 5, external_daily = 5`); const seen = []
    let r = await budget.drainDirectQueue(a, async p => { seen.push(p); return 'em_q' }); assert.deepEqual([r.sent, r.deferred], [0, 1], 'no budget: deferred without using an attempt'); assert.equal(seen.length, 0)
    assert.deepEqual((await q(db, `select state, attempts, next_attempt_at > now() later from email_direct_queue`))[0], { state: 'pending', attempts: 0, later: true })
    await db.exec(`update email_budget_settings set external_daily = 0, daily_limit = 100; update email_direct_queue set next_attempt_at = now()`)
    r = await budget.drainDirectQueue(a, async (p, key) => { seen.push([p.to, key]); throw Object.assign(new Error('x'), { statusCode: 500 }) }); assert.deepEqual([r.retry, r.sent], [1, 0]); assert.equal((await q(db, `select count(*)::int n from email_budget_ledger where state = 'released'`))[0].n, 1)
    const row1 = (await q(db, `select attempts, state, next_attempt_at > now() later from email_direct_queue`))[0]; assert.deepEqual(row1, { attempts: 1, state: 'pending', later: true }, 'transient error: back-off')
    await db.exec(`update email_direct_queue set next_attempt_at = now()`); r = await budget.drainDirectQueue(a, async (p, key) => { seen.push([p.to, key]); return 'em_ok' }); assert.equal(r.sent, 1)
    assert.equal(seen.at(-1)[1], 'direct-queue/' + id, 'stable provider idempotency key: a lost answer cannot cause a duplicate')
    assert.deepEqual((await q(db, `select state, payload::text p, provider_message_id from email_direct_queue`))[0], { state: 'sent', p: '{}', provider_message_id: 'em_ok' }, 'address and body are erased after sending')
    assert.equal((await budget.drainDirectQueue(a, async () => { throw new Error('must not run') })).claimed, 0, 'nothing is sent twice')
    await q(db, `select public.email_direct_enqueue('order_status', 'high', '{"to":"b@example.test","subject":"s","html":"h","from":"f"}'::jsonb, now())`); r = await budget.drainDirectQueue(a, async () => { throw Object.assign(new Error('v'), { statusCode: 422 }) }); assert.equal(r.failed, 1)
    await q(db, `select public.email_direct_enqueue('order_status', 'high', '{"to":"c@example.test","subject":"s2","html":"h","from":"f"}'::jsonb, now())`)
    for (let i = 0; i < 6; i++) { await db.exec(`update email_direct_queue set next_attempt_at = now() where state = 'pending'`); await budget.drainDirectQueue(a, async () => { throw Object.assign(new Error('x'), { statusCode: 503 }) }) }
    assert.deepEqual((await q(db, `select state, attempts, payload::text p from email_direct_queue where source = 'order_status' and attempts = 6`))[0], { state: 'failed', attempts: 6, p: '{}' })
  } finally { delete process.env.PRINTINGBG_EMAIL_BUDGET }
})

test('webhook route end to end: inert without a secret, bad signature 400, stale 400, applied, duplicate and replay idempotent, ignored events 200, unavailable database 500', async () => {
  const db = await boot(), a = adapter(db)
  class NextResponse extends Response { static json(b, i) { return Response.json(b, i) } }
  let fail = false
  const route = load('../app/api/webhooks/resend/route', { 'next/server': { NextResponse }, '@/lib/supabase/admin': { createAdminClient: () => fail ? { rpc: () => Promise.resolve({ data: null, error: { message: 'down' } }) } : a }, '@/lib/email-webhook': hook })
  const id = await outbox(db); await q(db, `select public.legal_mail_set_provider_id($1, 'em_w')`, [id])
  const post = (body, over = {}) => { const ts = over.ts ?? String(nowS()), svid = over.id ?? 'wh_' + ++n; return route.POST(new Request('https://x.test/api/webhooks/resend', { method: 'POST', body, headers: { 'svix-id': svid, 'svix-timestamp': ts, 'svix-signature': over.sig ?? sign(svid, ts, body) } })) }
  const body = JSON.stringify({ type: 'email.delivered', created_at: new Date().toISOString(), data: { email_id: 'em_w', to: ['a@example.test'] } })
  delete process.env.RESEND_WEBHOOK_SECRET; assert.equal((await post(body)).status, 404, 'inert until the secret exists')
  process.env.RESEND_WEBHOOK_SECRET = SECRET
  try {
    assert.equal((await post(body, { sig: 'v1,AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=' })).status, 400); assert.equal((await row(db, id)).delivery_state, null, 'a forged event changes nothing')
    const old = String(nowS() - 4000); assert.equal((await post(body, { ts: old, sig: sign('old', old, body), id: 'old' })).status, 400)
    const res = await post(body, { id: 'wh_fixed' }); assert.equal(res.status, 200); assert.equal((await res.json()).result, 'applied'); assert.equal((await row(db, id)).delivery_state, 'delivered')
    const again = await post(body, { id: 'wh_fixed' }); assert.equal(again.status, 200); assert.equal((await again.json()).result, 'duplicate', 'a provider retry or a replay is a no-op')
    assert.equal((await (await post(JSON.stringify({ type: 'email.opened', data: { email_id: 'em_w' } }))).json()).result, 'ignored')
    assert.equal((await post('{"type":"email.sent"')).status, 400, 'signed but broken payload')
    assert.equal((await post(' '.repeat(70_000))).status, 413)
    fail = true; assert.equal((await post(body.replace('em_w', 'em_z'))).status, 500, 'database unavailable: the provider will retry (same svix id is safe)'); fail = false
    assert.ok(!JSON.stringify((await q(db, `select * from email_provider_events`))).includes('example.test'), 'no address stored')
  } finally { delete process.env.RESEND_WEBHOOK_SECRET }
})

test('every Resend send is budgeted; the cron and the webhook are gated; logs carry no personal data; the previous migrations are untouched', () => {
  const email = F('src/lib/email.ts'), plans = F('src/lib/plans/notifications.ts')
  assert.equal([...email.matchAll(/resend\.(emails|batch)\.send\(/g)].length, 3, 'raw provider calls only in sendOne, sendQueuedMail and the budgeted broadcast batch')
  assert.ok(/sendWithBudget\(\{ source: 'broadcast'/.test(email) && /async function sendOne/.test(email) && /sendQueuedMail/.test(email))
  assert.ok(/sendWithBudget\(\{ source: 'plan_notification'/.test(plans))
  const queue = F('src/app/api/cron/email-queue/route.ts'), ready = F('src/lib/service-mail-ready.ts')
  assert.ok(/cronGate\(request, \{ enabled: general \|\| serviceMailReady\(\) \}\)/.test(queue) && /serviceOnly: true/.test(queue))
  assert.ok(/VERCEL_ENV === 'production'/.test(ready) && /STRIPE_MODE === 'live'/.test(ready) && /RESEND_API_KEY/.test(ready) && /CRON_SECRET/.test(ready))
  const route = F('src/app/api/webhooks/resend/route.ts'); assert.ok(route.indexOf('request.text()') < route.indexOf('verifySvixSignature(raw') && route.indexOf('verifySvixSignature(raw') < route.indexOf('parseResendEvent(raw'), 'raw body -> signature -> parse')
  assert.ok(/RESEND_WEBHOOK_SECRET/.test(route) && !/console\.(log|warn|error)\([^)]*(raw|body|email|\bto\b)/.test(route))
  assert.ok(/email-queue/.test(F('vercel.json')) && /legal_mail_set_provider_id/.test(F('src/lib/foundation/legal-mail.ts')))
  const sql = F('supabase/production/005k-04-email-delivery-and-budget.sql'); assert.ok(!/drop table|truncate|delete from public\.(shops|listings|orders|profiles)/i.test(sql), 'expand only'); assert.ok(/printingbg\.allow_production/.test(sql))
  for (const f of ['005k-01-d49-business-decisions', '005k-02-order-complaints-system', '005k-03-verification-mail-claim-health']) assert.ok(!/email_provider_events|email_budget/.test(F(`supabase/production/${f}.sql`)), f + ' is not edited')
})

test('rollback: functions restored to the 005k-03 behaviour, tables archived with their data, repeatable, nothing else changes; re-applying brings the feature back', async () => {
  const db = await boot(), id = await outbox(db); await q(db, `select public.legal_mail_set_provider_id($1, 'em_r')`, [id]); await ev(db, 'email.delivered', 'em_r'); await q(db, `select public.email_budget_reserve('t','critical',1,now())`)
  const fp = await fingerprint(db), rb = F('supabase/production/005k-04-rollback.sql'); await db.exec(rb); await db.exec(rb)
  assert.equal((await q(db, `select to_regprocedure('public.email_event_apply(text,text,text,timestamptz,text,text)') p`))[0].p, null); assert.equal((await q(db, `select to_regclass('public.email_provider_events') t`))[0].t, null)
  assert.equal((await q(db, `select count(*)::int n from rollback_archive_d58.email_provider_events`))[0].n, 1, 'history archived, not deleted'); assert.equal((await q(db, `select count(*)::int n from rollback_archive_d58.email_budget_ledger`))[0].n, 1)
  assert.deepEqual(await fingerprint(db), fp); assert.equal((await row(db, id)).delivery_state, 'delivered', 'the outbox keeps its delivery columns')
  const s = await q(db, `select public.legal_health_summary() h`); assert.ok(!('delivery' in s[0].h) && 'legal_mail' in s[0].h, '005k-03 health restored')
  const cid = await start(db); await ship(db, cid, 'sent'); assert.equal((await sweepFull(db, 0, 'sent')).changed >= 0, true, '005k-03 sweep works after the rollback')
  await db.exec(F('supabase/production/005k-04-email-delivery-and-budget.sql')); assert.equal((await q(db, `select count(*)::int n from email_provider_events`))[0].n, 0, 're-applying starts clean (the archive keeps the old rows)')
  await db.exec(rb); assert.equal((await q(db, `select count(*)::int n from information_schema.schemata where schema_name like 'rollback_archive_d58%'`))[0].n >= 2, true, 'a second rollback archives into its own schema')
})

test('D59: crash between provider acceptance and confirmation: stable key reuses the unit; events for ALL internal categories are tracked, only unknown ids are orphans', async () => {
  const db = await boot(), res = (key, src = 'order_status') => q(db, `select * from public.email_budget_reserve($1, 'high', 1, now(), $2)`, [src, key]).then(r => r[0])
  await db.exec(`update email_budget_settings set daily_limit = 10, external_daily = 0`)
  const a = await res('direct/k1'), again = await res('direct/k1'); assert.deepEqual([a.ok, again.ok, again.reason, again.id], [true, true, 'reuse', a.id], 'a retry with the same key reuses the reservation: no double count')
  assert.equal((await q(db, `select public.email_budget_status() s`))[0].s.daily_used, 1)
  await q(db, `select public.email_budget_commit($1, 'em_o1')`, [a.id]); assert.equal((await res('direct/k1')).reason, 'reuse', 'after commit a retry still does not count twice (the provider de-duplicates the mail by the same key)'); assert.equal((await q(db, `select public.email_budget_status() s`))[0].s.daily_used, 1)
  // events: ledger-tracked (non-legal category), legal, unknown
  assert.equal(await ev(db, 'email.delivered', 'em_o1'), 'tracked'); assert.deepEqual((await q(db, `select l.delivery_state, e.source from email_budget_ledger l, email_provider_events e where l.id = $1 and e.provider_message_id = 'em_o1'`, [a.id]))[0], { delivery_state: 'delivered', source: 'order_status' })
  assert.equal(await ev(db, 'email.delivery_delayed', 'em_o1'), 'tracked'); assert.equal((await q(db, `select delivery_state from email_budget_ledger where id = $1`, [a.id]))[0].delivery_state, 'delivered', 'ordering holds for every category')
  assert.equal(await ev(db, 'email.delivered', 'em_unknown'), 'orphan', 'a really unknown id stays an orphan (external sender)')
  // webhook faster than the worker's commit: kept as orphan, then adopted at commit
  const b = await res('direct/k2', 'invoice'); assert.equal(await ev(db, 'email.bounced', 'em_o2'), 'orphan'); await q(db, `select public.email_budget_commit($1, 'em_o2')`, [b.id])
  assert.deepEqual((await q(db, `select l.delivery_state, e.outcome, e.source from email_budget_ledger l join email_provider_events e on e.provider_message_id = l.provider_message_id where l.id = $1`, [b.id]))[0], { delivery_state: 'bounced', outcome: 'tracked', source: 'invoice' })
  const h = (await q(db, `select public.legal_health_summary() h`))[0].h.delivery; assert.equal(h.orphan_events, 0, 'only events older than 1 h count as orphans; tracked ones never do')
})

test('D59: missing/contradictory delivery blocks the automatic overdue (delayed, no event after 48 h, bounce); a confirmed delivery does not block it', async () => {
  const overdueAfter = async (setup) => { const db = await boot(), id = await start(db); await ship(db, id, 'sent'); const o = (await q(db, `select o.id from legal_mail_outbox o join seller_verification_cases c on o.dedupe_key = 'svev:' || c.notice_event_id::text where c.id = $1`, [id]))[0].id
    await q(db, `select public.legal_mail_set_provider_id($1::uuid, 'em_' || $1::text)`, [o]); await setup(db, o); const r = await sweepFull(db, 40, 'sent'); return r.overdue }
  assert.equal(await overdueAfter(async () => {}), 0, 'provider id known but NO delivery event 48 h after sending (webhook broken/silent): no automatic overdue')
  assert.equal(await overdueAfter(async (db, o) => ev(db, 'email.delivery_delayed', 'em_' + o)), 0, 'delayed: no overdue')
  assert.equal(await overdueAfter(async (db, o) => ev(db, 'email.bounced', 'em_' + o)), 0, 'bounced: no overdue')
  assert.equal(await overdueAfter(async (db, o) => { await ev(db, 'email.delivered', 'em_' + o); await ev(db, 'email.bounced', 'em_' + o) }), 0, 'contradictory: no overdue')
  assert.equal(await overdueAfter(async (db, o) => ev(db, 'email.delivered', 'em_' + o)), 1, 'confirmed delivery: the (flag-only) overdue works as before')
  const db = await boot(), id = await start(db); await ship(db, id, 'sent'); assert.equal((await sweepFull(db, 40, 'sent')).overdue, 1, 'without webhook tracking (no provider id) the old behaviour is unchanged')
})
