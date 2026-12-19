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

test('install is repeatable; run-log tasks and outbox kinds accept the new workers; every new function and table is closed to browser roles', async () => {
  const db = await boot()
  await q(db, `insert into billing_cron_runs(task) values ('legal-mail'), ('order-complaints'), ('seller-verification')`)
  await q(db, `select public.legal_mail_enqueue('k1','seller_verification','a@b.test','s','b'), public.legal_mail_enqueue('k2','order_complaint','a@b.test','s','b')`)
  await db.exec(`set role authenticated; set test.uid = '${OWNER}'`)
  for (const s of [`select public.legal_mail_claim(5, 5)`, `select public.seller_verification_sweep()`, `select public.seller_verification_decide(gen_random_uuid(), null, 'x', 'close', 'xxxxxxxxxxxx')`, `select public.legal_health_summary()`,
    `update seller_verification_cases set status = 'confirmed'`, `insert into seller_verification_events(case_id, actor_role, action) values (gen_random_uuid(), 'admin', 'closed')`, `delete from seller_verification_cases`])
    await assert.rejects(db.query(s), /permission denied|violates|foreign key/, s)
  await db.exec('reset role')
  assert.deepEqual(JSON.parse(JSON.stringify(await q(db, `select config from legal_rules where key = 'seller_confirmation'`)))[0].config, { window_days: 30, notice_basis: 'sent', reminder_days: [15, 7, 1] })
  assert.equal((await q(db, `select count(*)::int n from legal_rules where enabled`))[0].n, 0, 'every rule is still OFF')
})

test('official notification: 30-day window from the notification, idempotent, confirmed producers skipped, batch is bounded', async () => {
  const db = await boot()
  const id = await start(db); assert.equal(await start(db), id, 'a second start returns the same open case')
  assert.deepEqual((await q(db, `select notified_at, deadline_at, notice_state from seller_verification_cases`))[0], { notified_at: null, deadline_at: null, notice_state: 'pending_notice' }, 'queueing is not notification: no clock yet')
  await ship(db, id); const c = (await q(db, `select status, reasons, extract(epoch from deadline_at - notified_at)/86400 d from seller_verification_cases`))[0]; assert.equal(Math.round(c.d), 30); assert.equal(c.status, 'awaiting_seller'); assert.deepEqual(c.reasons.sort(), ['not_declared', 'stripe_not_complete'])
  await assert.rejects(start(db, SHOP, 0), /invalid_window/); await assert.rejects(start(db, '00000000-0000-0000-0000-0000000000ff'), /not_found/)
  assert.equal((await q(db, `select public.seller_verification_start_batch($1,'super_admin',30,50) n`, [STAFF]))[0].n, 1, 'only the shop without a case is started'); assert.equal((await q(db, `select public.seller_verification_start_batch($1,'super_admin',30,50) n`, [STAFF]))[0].n, 0)
  await db.exec(`update seller_profiles set verification_status = 'confirmed' where shop_id = '${SHOP}'; update seller_verification_cases set status = 'closed'`)
  assert.equal(await q(db, `select public.seller_verification_start('${SHOP}', null, 'system', 30) i`).then(r => r[0].i), null, 'an already confirmed producer is not notified again')
  assert.deepEqual(await events(db, id), ['admin:notified', 'system:clock_started'])
})

test('reminders at 15/7/1 days exactly once; a late sweep emits ONE reminder; overdue is only a flag: no shop, listing, plan or profile is touched and nothing is confirmed', async () => {
  const db = await boot(); const id = await start(db); await ship(db, id); const before = await fingerprint(db)
  assert.deepEqual(await sweep(db, 10), { changed: 0, reminded: 0, overdue: 0 }, '20 days left: nothing yet'); assert.deepEqual(await sweep(db, 16), { changed: 0, reminded: 1, overdue: 0 }, '14 days left: the 15-day reminder'); assert.deepEqual(await sweep(db, 16), { changed: 0, reminded: 0, overdue: 0 }, 'not twice')
  assert.deepEqual(await sweep(db, 20), { changed: 0, reminded: 0, overdue: 0 }); assert.deepEqual(await sweep(db, 24), { changed: 0, reminded: 1, overdue: 0 }, 'the 7-day reminder'); assert.deepEqual(await sweep(db, 29.5), { changed: 0, reminded: 1, overdue: 0 }, 'the 1-day threshold')
  assert.deepEqual((await q(db, `select reminders_sent r from seller_verification_cases`))[0].r.sort((a, b) => a - b), [1, 7, 15])
  assert.deepEqual(await sweep(db, 31), { changed: 1, reminded: 0, overdue: 1 }); assert.deepEqual(await sweep(db, 40), { changed: 0, reminded: 0, overdue: 0 }, 'overdue once')
  const c = (await q(db, `select status, reasons, overdue_at is not null o from seller_verification_cases`))[0]; assert.ok(c.o && c.reasons.includes('deadline_passed')); assert.equal(c.status, 'awaiting_seller')
  assert.deepEqual(await fingerprint(db), before, 'NOTHING else changed: shops, listings, seller profiles are byte-identical')
  assert.equal((await q(db, `select verification_status from seller_profiles where shop_id = '${SHOP}'`))[0].verification_status, 'unconfirmed')
  assert.ok((await events(db, id)).includes('system:overdue')); const late = await boot(); const lid = await start(late); await ship(late, lid); assert.deepEqual(await sweep(late, 28), { changed: 0, reminded: 1, overdue: 0 }, 'a sweep that was down for weeks sends one reminder, not three')
  assert.equal((await events(late, lid)).filter(e => e === 'system:reminded').length, 1)
})

test('hybrid verification: Stripe facts and the declaration produce reasons; entity_type only asks for a review; automation never confirms; an administrator decides', async () => {
  const db = await boot(); const id = await start(db); await ship(db, id); const st = async () => (await q(db, `select status, reasons from seller_verification_cases where id = $1`, [id]))[0]
  await db.exec(`update seller_profiles set seller_type = 'hobbyist', stripe_state = 'enabled' where shop_id = '${SHOP}'`); await sweep(db, 1); assert.deepEqual(await st(), { status: 'ready_for_review', reasons: [] })
  await db.exec(`update seller_profiles set stripe_type_review = true where shop_id = '${SHOP}'`); await sweep(db, 1); assert.deepEqual(await st(), { status: 'needs_review', reasons: ['entity_type_mismatch'] })
  await db.exec(`update seller_profiles set stripe_type_review = false, stripe_state = 'closed' where shop_id = '${SHOP}'`); await sweep(db, 1); assert.deepEqual(await st(), { status: 'needs_review', reasons: ['stripe_problem'] })
  await db.exec(`update seller_profiles set stripe_state = 'verification_pending' where shop_id = '${SHOP}'`); await sweep(db, 1); assert.equal((await st()).status, 'awaiting_seller')
  assert.equal((await q(db, `select verification_status, seller_type from seller_profiles where shop_id = '${SHOP}'`))[0].verification_status, 'unconfirmed', 'no sweep ever confirms')
  const dec = (d, note, who = STAFF) => q(db, `select public.seller_verification_decide($1,$2,'operator',$3,$4) r`, [id, who, d, note]).then(r => r[0].r)
  await assert.rejects(dec('request_info', 'кратко'), /note_required/); await assert.rejects(dec('wipe', 'xxxxxxxxxxxx'), /invalid_decision/)
  assert.equal(await dec('request_info', 'Моля, прикачете документ за регистрация'), true); await db.exec(`update seller_profiles set seller_type = 'unset' where shop_id = '${SHOP}'`)
  await assert.rejects(dec('confirm', ''), /not_declared/, 'a producer without a declared type cannot be confirmed')
  await db.exec(`update seller_profiles set seller_type = 'trader_company' where shop_id = '${SHOP}'`)
  const race = await Promise.all([dec('confirm', 'Проверен от администратор'), dec('confirm', 'Проверен от администратор')]); assert.deepEqual(race.sort(), [false, true], 'concurrent confirm: exactly one wins')
  assert.equal((await q(db, `select verification_status from seller_profiles where shop_id = '${SHOP}'`))[0].verification_status, 'confirmed'); assert.equal(await dec('close', 'Закъсняло приключване'), false, 'a decided case is final')
  assert.equal((await q(db, `select count(*)::int n from audit_log where entity_id = $1 and action like 'seller_verification.%'`, [id]))[0].n >= 4, true, 'administrative audit')
  assert.equal((await q(db, `select count(*)::int n from audit_log where action = 'seller.verification' and role = 'operator'`))[0].n, 1, 'confirmation goes through seller_set_verification with the real role')
  assert.deepEqual((await events(db, id)).filter(e => !e.endsWith('evaluated')), ['admin:notified', 'system:clock_started', 'admin:info_requested', 'admin:confirmed'])
})

test('the 30-day clock starts only when the notice counts as given: queued/failed never start it, sent starts it (default), delivered is configurable, a failed notice can be re-sent', async () => {
  const stateOf = async (db, id) => (await q(db, `select notice_state, notified_at is not null started, reasons from seller_verification_cases where id = $1`, [id]))[0]
  let db = await boot(), id = await start(db); await sweepFull(db, 0); assert.equal((await stateOf(db, id)).notice_state, 'pending_notice')
  await ship(db, id, 'pending'); let c = await stateOf(db, id); assert.deepEqual([c.notice_state, c.started], ['queued', false], 'queued: no clock'); assert.deepEqual(await sweepFull(db, 20, 'sent').then(r => [r.reminded, r.overdue]), [0, 0], 'no reminders or overdue without a clock')
  await db.exec(`update legal_mail_outbox set state = 'sent', sent_at = now()`); await sweepFull(db, 0, 'delivered'); c = await stateOf(db, id); assert.deepEqual([c.notice_state, c.started], ['sent', false], "basis 'delivered': sent is not enough")
  await q(db, `select public.legal_mail_mark_delivery('svev:' || notice_event_id::text, true) from seller_verification_cases`); await sweepFull(db, 0, 'delivered'); c = await stateOf(db, id); assert.deepEqual([c.notice_state, c.started], ['delivered', true], "basis 'delivered': delivered starts it")
  db = await boot(); id = await start(db); await ship(db, id, 'pending'); await sweepFull(db, 0, 'queued'); assert.equal((await stateOf(db, id)).started, true, "basis 'queued' (not recommended) starts at queueing")
  db = await boot(); id = await start(db); await ship(db, id, 'failed'); c = await stateOf(db, id); assert.deepEqual([c.notice_state, c.started], ['failed', false], 'provider failure: no clock'); assert.ok(c.reasons.includes('notice_failed'))
  assert.ok((await events(db, id)).includes('system:notice_failed')); assert.equal((await sweepFull(db, 40)).overdue, 0, 'a notice that never arrived can never make a case overdue')
  await assert.rejects(q(db, `select public.seller_verification_decide($1,$2,'operator','resend_notice','Повторно изпращане')`, [id, STAFF]).then(async () => q(db, `select public.seller_verification_decide($1,$2,'operator','resend_notice','Повторно изпращане')`, [id, STAFF])), /notice_not_failed/, 'only a failed notice can be re-sent, once')
  const oldEvent = (await q(db, `select count(*)::int n from seller_verification_events where action = 'notified'`))[0].n; assert.equal(oldEvent, 2, 'a new notice event was created')
  db = await boot(); id = await start(db); await ship(db, id, 'none'); c = await stateOf(db, id); assert.equal(c.notice_state, 'failed', 'no address, nothing queued: failed, not silently waiting')
  db = await boot(); id = await start(db); await ship(db, id, 'sent'); await db.exec(`update legal_mail_outbox set state = 'failed'`); await sweepFull(db, 0); assert.equal((await stateOf(db, id)).started, true, 'a later bounce does not move a clock that already started'); assert.equal((await q(db, `select public.legal_mail_mark_delivery('nope', true) r`))[0].r, false)
})

test('RLS: the owner sees only their case and the seller-visible events, nobody writes from the browser', async () => {
  const db = await boot(); const id = await start(db); await ship(db, id); await db.exec(`update seller_profiles set seller_type = 'hobbyist', stripe_state = 'enabled' where shop_id = '${SHOP}'`); await sweep(db, 1)
  await db.exec(`insert into audit_log(action) values ('noop'); grant select on auth.users to authenticated`)
  for (const [uid, cases, evs] of [[OWNER, 1, 2], [OWNER2, 0, 0], [STAFF, 0, 0]]) { await db.exec(`set role authenticated; set test.uid = '${uid}'`)
    assert.equal((await q(db, `select count(*)::int n from seller_verification_cases`))[0].n, cases, uid); assert.equal((await q(db, `select count(*)::int n from seller_verification_events`))[0].n, evs, uid + ' events (evaluated is hidden)'); await db.exec('reset role') }
  assert.ok(id)
})

test('notices: one mail per event to the owner, text is neutral (no sanction, no legal promise), crash-safe retry, a missing address never blocks the queue', async () => {
  const db = await boot(); const id = await start(db)
  await db.exec(`alter table legal_mail_outbox drop constraint legal_mail_outbox_kind_check; alter table legal_mail_outbox add constraint legal_mail_outbox_kind_check check (kind in ('complaint_response','seller_verification'))`)
  const admin = { rpc(name, args = {}) { const keys = Object.keys(args), run = async () => { try { const r = await db.query(`select * from public.${name}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')})`, keys.map(k => args[k]))
    return { data: r.fields.length > 1 ? r.rows : r.rows[0]?.[r.fields[0].name] ?? null, error: null } } catch (e) { return { data: null, error: { message: e.message } } } }
    return { then: (a, b) => run().then(a, b), throwOnError: () => run().then(r => { if (r.error) throw new Error(r.error.message); return r }) } } }
  assert.deepEqual(await sv.flushVerificationNotices(admin), { queued: 1, marked: 1 }); assert.deepEqual(await sv.flushVerificationNotices(admin), { queued: 0, marked: 0 })
  await db.exec(`update seller_verification_events set notified_at = null`); await sv.flushVerificationNotices(admin); assert.equal((await q(db, `select count(*)::int n from legal_mail_outbox`))[0].n, 1, 'dedupe after a crash')
  await db.exec(`update legal_mail_outbox set state = 'sent', sent_at = now()`); await sweepFull(db, 0)
  await sweep(db, 16); await sweep(db, 31); await q(db, `select public.seller_verification_decide($1,$2,'operator','request_info','Допълнете данните си')`, [id, STAFF]); await sv.flushVerificationNotices(admin)
  const rows = await q(db, `select to_email, subject, body from legal_mail_outbox`); assert.equal(rows.length, 4); assert.ok(rows.every(r => r.to_email === 'seller@example.test'))
  const text = rows.map(r => r.subject + ' ' + r.body).join(' '); assert.ok(!/блокир|затвор|спир|наказ|такса|глоб/i.test(text), 'no sanction wording'); assert.ok(/не е ограничен автоматично/.test(text), 'the overdue notice says nothing is restricted automatically')
  await db.exec(`update auth.users set email = null where id = '${OWNER}'`); await q(db, `select public.seller_verification_decide($1,$2,'operator','close','Приключен без потвърждение')`, [id, STAFF]); assert.deepEqual(await sv.flushVerificationNotices(admin), { queued: 0, marked: 1 })
  assert.equal(sv.verificationMail({ event_id: 'e', case_id: 'c', action: 'evaluated', note: null, shop_id: 's', deadline_at: new Date().toISOString(), owner_email: 'x' }), null)
})

test('mail claim: the daily cap is shared by concurrent workers, rows are leased once, a crashed worker\'s lease expires, held rows wait', async () => {
  const db = await boot()
  await db.exec(`insert into legal_mail_outbox(dedupe_key, kind, to_email, subject, body) select 'm' || g, 'complaint_response', 'a' || g || '@x.test', 's', 'b' from generate_series(1, 10) g`)
  const claim = async (limit, cap) => (await q(db, `select * from public.legal_mail_claim($1, $2)`, [limit, cap])).map(r => r.id)
  const [a, b, c] = await Promise.all([claim(10, 3), claim(10, 3), claim(10, 3)]); const all = [...a, ...b, ...c]
  assert.equal(all.length, 3, 'three concurrent workers, cap 3: three rows in total'); assert.equal(new Set(all).size, 3, 'no row is handed out twice')
  assert.equal((await claim(10, 3)).length, 0, 'the claimed rows count against the cap while in flight')
  await db.exec(`update legal_mail_outbox set state = 'sent', sent_at = now(), claimed_until = null where id = '${a[0]}'`); assert.equal((await claim(10, 3)).length, 0, 'one sent + two in flight = cap reached')
  await db.exec(`update legal_mail_outbox set claimed_until = now() - interval '1 minute' where id = '${b[0] ?? a[1]}'`); assert.equal((await claim(10, 4)).length, 2, 'cap 4 - 1 sent - 1 in flight = 2: the expired lease is available again, within the cap')
  await db.exec(`update legal_mail_outbox set claimed_until = null, hold_until = now() + interval '1 hour'`); assert.equal((await claim(10, 100)).length, 0, 'held rows (provider quota / allow-list) are not claimed')
  // other workers share the account: invoice mails and plan notices count against the total ceiling, legal mail yields
  await db.exec(`create table billing_document_emails(document_id uuid, state text, sent_at timestamptz); create table plan_notifications(id serial, email_sent_at timestamptz);
    insert into billing_document_emails select gen_random_uuid(), 'sent', now() from generate_series(1, 30); insert into plan_notifications(email_sent_at) select now() from generate_series(1, 20);
    insert into billing_document_emails values (gen_random_uuid(), 'sent', now() - interval '2 days'); update legal_mail_outbox set hold_until = null, claimed_until = null, state = 'pending', sent_at = null`)
  assert.equal((await q(db, `select public.mail_other_sent_today() n`))[0].n, 50, 'only today, only sent')
  assert.equal((await q(db, `select * from public.legal_mail_claim(100, 100, 55)`)).length, 5, 'total ceiling 55 - 50 others = 5 for legal mail, although the legal cap would allow 100')
  assert.equal((await q(db, `select * from public.legal_mail_claim(100, 100, 55)`)).length, 0, 'and the rest waits')
  assert.equal((await claim(0, 5)).length, 0); assert.equal((await claim(5, 0)).length, 0, 'cap 0 sends nothing')
  const src = F('src/lib/foundation/legal-mail.ts'); assert.ok(src.includes("rpc('legal_mail_claim'") && src.includes('claimed_until: null'), 'the worker uses the claim and always releases it')
  assert.equal(delivery.mailTotalCap({}), 80); assert.equal(delivery.mailTotalCap({ PRINTINGBG_MAIL_DAILY_TOTAL: '60' }), 60); assert.equal(delivery.mailDailyCap({ PRINTINGBG_MAIL_DAILY_CAP: '7' }), 7); assert.equal(delivery.mailDailyCap({}), 40); assert.equal(delivery.mailDailyCap({ PRINTINGBG_MAIL_DAILY_CAP: '-1' }), 40)
})

test('health: counters come from legal_health_summary, the new workers are expected only when enabled, and every issue is reported without personal data', async () => {
  const db = await boot(); await start(db); await db.exec(`insert into legal_mail_outbox(dedupe_key, kind, to_email, subject, body, state, created_at) values ('h1', 'complaint_response', 'a@x.test', 's', 'b', 'failed', now())`)
  const s = (await q(db, `select public.legal_health_summary() r`))[0].r; assert.equal(s.verification.open, 1); assert.equal(s.legal_mail.failed_24h, 1); assert.equal(s.complaints.escalated_waiting, 0); assert.ok(!JSON.stringify(s).includes('@'))
  const ev = health.evaluateHealth({ ...s, cron: {} }, { PRINTINGBG_LEGAL_MAIL: 'true', PRINTINGBG_ORDER_COMPLAINTS: 'true', PRINTINGBG_SELLER_VERIFICATION: 'true' })
  const codes = ev.issues.map(i => i.code); for (const c of ['cron_legal-mail_never', 'cron_order-complaints_never', 'cron_seller-verification_never', 'legal_mail_failed']) assert.ok(codes.includes(c), c)
  assert.ok(!health.evaluateHealth({ ...s, cron: {} }, {}).issues.some(i => i.code.startsWith('cron_')), 'nothing is expected while the workers are off')
  const ok = health.evaluateHealth({ cron: { 'legal-mail': { runs: 5, last_success_age_s: 60 }, 'order-complaints': { runs: 5, last_success_age_s: 60 }, 'seller-verification': { runs: 1, last_success_age_s: 3600 } },
    legal_mail: { oldest_pending_seconds: 10 }, complaints: {}, verification: {} }, { PRINTINGBG_LEGAL_MAIL: 'true', PRINTINGBG_ORDER_COMPLAINTS: 'true', PRINTINGBG_SELLER_VERIFICATION: 'true' }); assert.equal(ok.status, 'healthy')
  const bad = health.evaluateHealth({ legal_mail: { oldest_pending_seconds: 9000, stuck_claims: 1 }, complaints: { escalated_over_72h: 2, unnotified_events: 1 }, verification: { review_waiting_over_7d: 1, unnotified_events: 1, notice_failed: 1 } }, {}); assert.equal(bad.status, 'critical')
  for (const c of ['legal_mail_backlog', 'legal_mail_stuck', 'complaint_escalated_waiting', 'complaint_notices_pending', 'verification_review_waiting', 'verification_notices_pending', 'verification_notice_failed']) assert.ok(bad.issues.some(i => i.code === c), c)
  assert.ok(F('src/lib/billing/health.ts').includes("rpc('legal_health_summary')"))
})

test('routes, cron and UI: rule first (404 while off), roles from the session, notify = super admin + explicit confirmation, cron flagged and protected, the seller sees the deadline', () => {
  for (const r of ['src/app/api/admin/seller-verification/notify/route.ts', 'src/app/api/admin/seller-verification/[id]/decide/route.ts']) { const s = F(r); assert.ok(s.includes('verificationGate('), r); assert.ok(!/body\??\.\s*(user|actor|role)/i.test(s) && !/p_actor: (b|body)/.test(s), r + ' no identity from the request') }
  const gate = F('src/lib/foundation/seller-verification-api.ts'); assert.ok(gate.indexOf("ruleEnabled('seller_confirmation')") < gate.indexOf('getCurrentUserAndRole()'))
  assert.ok(F('src/app/api/admin/seller-verification/notify/route.ts').includes("ruleEnabled('seller_type_form')"), 'notification needs the seller-type form'); assert.ok(F('src/app/api/admin/seller-verification/notify/route.ts').includes("verificationGate('super_admin')") && F('src/app/api/admin/seller-verification/notify/route.ts').includes("'NOTIFY'"))
  const cron = F('src/app/api/cron/seller-verification/route.ts'); assert.ok(cron.includes('cronGate(request') && cron.includes("PRINTINGBG_SELLER_VERIFICATION === 'true'") && cron.includes("ruleEnabled('seller_confirmation')") && cron.includes("tracked('seller-verification'"))
  assert.ok(JSON.parse(F('vercel.json')).crons.some(c => c.path === '/api/cron/seller-verification'))
  assert.ok(F('src/lib/foundation/rules.ts').includes("'seller_confirmation'") && F('src/components/dashboard/navigation.ts').includes('/admin/seller-verification'))
  assert.ok(F('src/app/admin/seller-verification/page.tsx').includes("hasMinRole(role, 'operator')") && F('src/components/seller/SellerStatusPanel.tsx').includes('data.verification'))
  const sql = F('supabase/production/005k-03-verification-mail-claim-health.sql'); assert.ok(!/update public\.(shops|listings|plans|seller_profiles)\b/i.test(sql.replace(/--.*$/gm, '')), 'the verification SQL never updates shops, listings, plans or seller profiles directly')
  assert.ok(!/entity_type\s*(=|<>)\s*'(company|individual)'.*verification_status/i.test(sql), 'the legal status is never derived from the entity type')
})

test('joint rollout: 005k-02 then 005k-03 with live data; rollback in reverse order (03 then 02) loses nothing, restores the D50 behaviour, and the pair can be applied again', async () => {
  const db = await boot(); const O = '00000000-0000-0000-0000-0000000000c1', B = '00000000-0000-0000-0000-0000000000d1'
  await db.exec(`insert into orders(id, buyer_id, shop_id, status) values ('${O}', '${B}', '${SHOP}', 'new')`)
  await q(db, `select public.order_complaint_submit($1, $2, 'defect', 'Артикулът е с дефект')`, [O, B])
  const vid = await start(db); await ship(db, vid)
  const before = { ev: (await q(db, `select count(*)::int n from order_complaint_events`))[0].n, vev: (await q(db, `select count(*)::int n from seller_verification_events`))[0].n }
  await db.exec(F('supabase/production/005k-03-rollback.sql')); await db.exec(F('supabase/production/005k-02-rollback.sql'))
  assert.equal((await q(db, `select count(*)::int n from rollback_archive_d52.seller_verification_events`))[0].n, before.vev, 'verification history archived')
  assert.equal((await q(db, `select count(*)::int n from rollback_archive_d51.order_complaint_events`))[0].n, before.ev, 'complaint history archived')
  assert.equal((await q(db, `select count(*)::int n from order_complaints`))[0].n, 1, 'the complaint itself (D50 table) stays in place')
  assert.equal((await q(db, `select count(*)::int n from pg_proc where proname = 'order_complaint_submit'`))[0].n, 1, 'D50 submit function restored')
  await assert.rejects(q(db, `select public.order_complaint_submit($1, $2, 'defect', 'Артикулът е с дефект')`, [O, B]), /already_open/, 'D50 behaviour works after rollback')
  assert.equal((await q(db, `select count(*)::int n from legal_rules where enabled`))[0].n, 0)
  await db.exec(F('supabase/production/005k-02-order-complaints-system.sql')); await db.exec(F('supabase/production/005k-03-verification-mail-claim-health.sql'))
  assert.equal((await q(db, `select count(*)::int n from order_complaints`))[0].n, 1, 're-apply keeps the complaint')
  assert.equal((await q(db, `select count(*)::int n from legal_rules where enabled`))[0].n, 0, 'every rule still OFF after re-apply')
  // wrong order (02 before 03) must not fail either; nothing is lost
  await db.exec(F('supabase/production/005k-02-rollback.sql')); await db.exec(F('supabase/production/005k-03-rollback.sql'))
})

test('rollback keeps the data in an archive schema and drops the functions', async () => {
  const db = await boot(); await start(db)
  await db.exec(F('supabase/production/005k-03-rollback.sql'))
  assert.equal((await q(db, `select count(*)::int n from rollback_archive_d52.seller_verification_cases`))[0].n, 1); assert.equal((await q(db, `select count(*)::int n from rollback_archive_d52.seller_verification_events`))[0].n, 1)
  assert.equal((await q(db, `select count(*)::int n from pg_proc where proname like 'seller_verification%' or proname in ('legal_mail_claim','legal_health_summary')`))[0].n, 0)
  assert.equal((await q(db, `select config from legal_rules where key = 'seller_confirmation'`))[0].config.reminder_days, undefined)
})
