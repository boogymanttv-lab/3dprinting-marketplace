import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'

// Mission 005I-C: the automation SQL (005i-01) on the same Production-faithful PostgreSQL baseline as 005G/005H (004c-01 .. 005h-01).
// Real SQL, no mocks: state-aware intervals, leased oldest-due-first claims, no starvation, lease expiry and recovery, back-off, release,
// checkout recovery windows, mail deferral without losing an attempt, the dead-letter sweep, the run log, the aggregate health summary,
// privileges, and "none of this changes a right".
const file = name => new URL('../supabase/' + name, import.meta.url)
const baseline = ['001_initial', '003_stripe_billing', '004_admin_and_lifecycle', '005_stripe_connect', '007_requests',
  '011_order_phone', '012_order_items', '013_plan_starts_at', '015_credits_and_promotions']
const files = baseline.map(name => file('migrations/' + name + '.sql'))

test('005I-C automation SQL on a Production-faithful PostgreSQL baseline', {
  skip: files.every(f => existsSync(f)) ? false : 'requires the project’s private baseline migrations',
}, async t => {
  const db = new PGlite()
  t.after(() => db.close())
  const one = async (q, args) => (await db.query(q, args)).rows[0]
  const rows = async (q, args) => (await db.query(q, args)).rows
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth;
    create function auth.uid() returns uuid language sql as $$ select null::uuid $$;
    create table auth.users(id uuid primary key default gen_random_uuid(),email text, raw_user_meta_data jsonb);
    create function uuid_generate_v4() returns uuid language sql as $$select gen_random_uuid()$$;`)
  for (const f of files) await db.exec(readFileSync(f, 'utf8').replace(/^create extension .*$/gmi, ''))
  await db.exec("update plans set max_listings=10 where id='free'; update plans set max_listings=30 where id='pro'; update plans set max_listings=60 where id='business'")
  await db.exec(`set printingbg.supabase_project_ref='gyzjiwuaczfjrkztwjzm'; set printingbg.live_account='acct_fixture';`)
  const prod = n => readFileSync(file('production/' + n + '.sql'), 'utf8')
  for (const n of ['004c-01-live-billing', '004c-02-stock-and-notifications', '004c-03-email-and-finance', '004c-17-protect-listing-entitlements',
    '005e-03-protect-listing-moderation', '005f-01-listing-archive', '005g-01-plan-catalog', '005g-02-listing-states-and-limits',
    '005g-03-plan-notification-delivery', '005h-01-subscription-lifecycle']) {
    try { await db.exec(prod(n)) } catch (e) { throw new Error(n + ': ' + e.message) }
  }
  // the guard refuses any other database, and the file is atomic
  await db.exec("set printingbg.supabase_project_ref='other'")
  await assert.rejects(db.exec(prod('005i-01-automation-reliability')), /verified Production project/)
  await db.exec("rollback; set printingbg.supabase_project_ref='gyzjiwuaczfjrkztwjzm'")
  const before = await one('select (select count(*) from shops) s, (select count(*) from billing_subscriptions) b')
  await db.exec(prod('005i-01-automation-reliability'))
  await db.exec(prod('005i-01-automation-reliability')) // idempotent: a second run changes nothing and fails nowhere
  assert.deepEqual(await one('select (select count(*) from shops) s, (select count(*) from billing_subscriptions) b'), before)

  // ---------- fixtures: one seller/shop per subscription (one current subscription per user)
  const day = 86400, now = () => Math.floor(Date.now() / 1000)
  let clock = Date.now(), evt = 0
  const mkSub = async (n, over = {}, paidPlan = 'build') => {
    const { id: user } = await one(`insert into auth.users(email) values('u${n}@fixture.invalid') returning id`)
    const { id: shop } = await one("insert into shops(owner_id,name,slug,plan_id) values($1,$2,$3,'free') returning id", [user, 'S' + n, 's' + n])
    const { id: co } = await one(`insert into billing_checkouts(user_id,shop_id,kind,customer,plan_id,price_id,amount,payload,session_id)
      values($1,$2,'subscription','cus_'||$3,'pro','price_x',499,'{}',$4) returning id`, [user, shop, String(n), 'cs_live_' + n])
    const end = now() + 30 * day
    const data = { subscription: 'sub_' + n, customer: 'cus_' + n, status: 'active', item: 'si_' + n, price: 'price_build', price_plan: 'build',
      period_start: now(), period_end: end, cancel_at_period_end: false, cancel_at: null, canceled_at: null, ended_at: null,
      pending_plan: null, pending_expires_at: null, schedule: null, scheduled_plan: null, scheduled_at: null,
      latest_invoice: 'in_' + n, latest_invoice_status: 'paid', paid: paidPlan ? { invoice: 'in_' + n, created: 1000, plan: paidPlan, until: end, amount: 499 } : null,
      observed_ms: ++clock, ...over }
    await one('select apply_subscription_state($1,$2,$3,$4,$5,$6) r', ['acct_fixture', 'evt_' + ++evt, 'invoice.paid', now(), co, data])
    return { user, shop, checkout: co, sub: 'sub_' + n }
  }
  const row = c => one('select * from billing_subscriptions where checkout_id=$1', [c])
  const setDue = (c, minutesAgo) => db.query("update billing_subscriptions set reconcile_next_at = now() - ($2||' minutes')::interval where checkout_id=$1", [c, String(minutesAgo)])
  const interval = async c => (await one('select extract(epoch from billing_reconcile_interval(s))::int sec from billing_subscriptions s where checkout_id=$1', [c])).sec

  const healthy = await mkSub(1)
  const risky = await mkSub(2, { status: 'past_due', latest_invoice_status: 'open' })
  const pending = await mkSub(3, { pending_plan: 'pro', pending_expires_at: now() + day })
  const expiring = await mkSub(4, { cancel_at_period_end: true })
  const soon = await mkSub(5, { period_end: now() + day })
  const lapsed = await mkSub(6, {}, 'build')
  await db.query("update billing_subscriptions set paid_until = now() - interval '2 hours' where checkout_id=$1", [lapsed.checkout])
  const ended = await mkSub(7, { status: 'canceled', ended_at: now() - 60 })
  const longEnded = await mkSub(8, { status: 'canceled', ended_at: now() - 60 })
  await db.query("update billing_subscriptions set ended_at = now() - interval '9 days' where checkout_id=$1", [longEnded.checkout])

  // ---------- intervals follow the risk
  assert.equal(await interval(healthy.checkout), 6 * 3600, 'a healthy subscription is looked at every 6 hours')
  for (const c of [risky, pending, lapsed]) assert.equal(await interval(c.checkout), 900, 'unpaid / in flight / lapsed: every 15 minutes')
  for (const c of [expiring, soon]) assert.equal(await interval(c.checkout), 3600, 'ending or changing soon: hourly')
  assert.equal(await interval(ended.checkout), 86400, 'recently ended: daily')
  assert.equal(await interval(longEnded.checkout), null, 'ended more than 7 days ago: never again')

  // ---------- claim: bounded, oldest due first, leased
  await db.query("update billing_subscriptions set reconcile_next_at = now() + interval '1 day'")
  assert.deepEqual(await rows('select * from billing_reconcile_claim(10)'), [], 'nothing due: an empty claim (the worker then exits without Stripe)')
  await setDue(healthy.checkout, 600); await setDue(risky.checkout, 300); await setDue(expiring.checkout, 100)
  await assert.rejects(one('select * from billing_reconcile_claim(0)'), /Invalid limit/)
  await assert.rejects(one('select * from billing_reconcile_claim(26)'), /Invalid limit/)
  let got = await rows('select * from billing_reconcile_claim(2)')
  assert.deepEqual(got.map(r => r.subscription), ['sub_1', 'sub_2'], 'bounded by the limit, the OLDEST due first (a healthy old row is not starved by risky ones)')
  assert.deepEqual((await rows('select subscription from billing_reconcile_claim(10)')).map(r => r.subscription), ['sub_4'], 'leased rows are not claimed twice')
  assert.equal((await rows('select * from billing_reconcile_claim(10)')).length, 0)

  // ---------- lease expiry and recovery after a crash
  await db.query("update billing_subscriptions set reconcile_lease_until = now() - interval '1 minute' where checkout_id=$1", [healthy.checkout])
  got = await rows('select * from billing_reconcile_claim(10)')
  assert.deepEqual(got.map(r => r.subscription), ['sub_1'], 'a crashed worker’s lease expires and the row is claimed again')
  const oldLease = (await row(healthy.checkout)).reconcile_lease
  assert.equal((await one('select billing_reconcile_finish($1,$2,true) ok', [healthy.checkout, crypto.randomUUID()])).ok, false, 'a stale or foreign lease changes nothing')

  // ---------- finish: ok moves the row to the back by its OWN interval; failures back off; Retry-After is honoured
  assert.equal((await one('select billing_reconcile_finish($1,$2,true) ok', [healthy.checkout, oldLease])).ok, true)
  let h = await row(healthy.checkout)
  assert.equal(h.reconcile_lease, null); assert.equal(h.reconcile_failures, 0); assert.ok(h.reconciled_at)
  const gap = (await one("select extract(epoch from reconcile_next_at - reconciled_at)::int g from billing_subscriptions where checkout_id=$1", [healthy.checkout])).g
  assert.equal(gap, 6 * 3600)
  await db.query("update billing_subscriptions set reconcile_lease_until = now() - interval '1 minute' where reconcile_lease is not null and checkout_id <> $1", [healthy.checkout])
  const [c2] = await rows('select * from billing_reconcile_claim(1)')
  await one('select billing_reconcile_finish($1,$2,false,$3) ok', [c2.checkout_id, c2.lease, 'boom'])
  let f = await row(c2.checkout_id)
  assert.equal(f.reconcile_failures, 1); assert.equal(f.reconcile_error, 'boom')
  assert.equal((await one('select extract(epoch from reconcile_next_at - now())::int s from billing_subscriptions where checkout_id=$1', [c2.checkout_id])).s >= 890, true, 'first failure: back off about 15 minutes')
  await db.query("update billing_subscriptions set reconcile_next_at = now() + interval '1 day', reconcile_lease=null, reconcile_lease_until=null where checkout_id <> $1", [c2.checkout_id])
  await db.query("update billing_subscriptions set reconcile_next_at = now() - interval '1 minute' where checkout_id=$1", [c2.checkout_id])
  const [c3] = await rows('select * from billing_reconcile_claim(1)')
  await one('select billing_reconcile_finish($1,$2,false,$3,$4) ok', [c3.checkout_id, c3.lease, 'rate', 7200])
  const wait = (await one('select extract(epoch from reconcile_next_at - now())::int s from billing_subscriptions where checkout_id=$1', [c3.checkout_id])).s
  assert.ok(wait >= 7100 && wait <= 7300, 'never sooner than Stripe Retry-After (2 h here), back-off 30 min is the floor: ' + wait)
  assert.equal((await row(c3.checkout_id)).reconcile_failures, 2)
  // release: hands a row back without counting a failure
  await db.query("update billing_subscriptions set reconcile_next_at = now() - interval '1 minute', reconcile_failures=0 where checkout_id=$1", [risky.checkout])
  const [c4] = await rows('select * from billing_reconcile_claim(1)')
  assert.equal((await one("select billing_reconcile_release($1,$2, now() + interval '2 minutes') ok", [c4.checkout_id, c4.lease])).ok, true)
  const rel = await row(c4.checkout_id)
  assert.equal(rel.reconcile_failures, 0); assert.equal(rel.reconcile_lease, null)

  // ---------- no starvation: a long queue is served strictly by due time, each served row goes to the back
  await db.query("update billing_subscriptions set reconcile_next_at = now() + interval '1 day', reconcile_lease=null, reconcile_lease_until=null")
  const order = [healthy, risky, pending, expiring, soon, lapsed]
  for (const [i, c] of order.entries()) await setDue(c.checkout, 600 - i * 10) // healthy oldest ... lapsed newest
  const seen = []
  for (let round = 0; round < 3; round++) {
    for (const r of await rows('select * from billing_reconcile_claim(2)')) {
      seen.push(r.subscription)
      await one('select billing_reconcile_finish($1,$2,true) ok', [r.checkout_id, r.lease])
    }
  }
  assert.deepEqual(seen, ['sub_1', 'sub_2', 'sub_3', 'sub_4', 'sub_5', 'sub_6'], 'every due row is served once, oldest first; none is skipped')

  // ---------- checkout recovery windows
  const { id: u9 } = await one("insert into auth.users(email) values('u9@fixture.invalid') returning id")
  const { id: s9 } = await one("insert into shops(owner_id,name,slug,plan_id) values($1,'S9','s9','free') returning id", [u9])
  const mkPending = async (age, session) => (await one(`insert into billing_checkouts(user_id,shop_id,kind,customer,plan_id,price_id,amount,payload,session_id,created_at)
    values($1,$2,'subscription','cus_9','pro','price_x',499,'{}',$3, now() - ($4||' minutes')::interval) returning id`, [u9, s9, session, String(age)])).id
  const young = await mkPending(5, 'cs_live_y')
  assert.equal((await rows('select * from billing_recovery_claim(5)')).length, 0, 'younger than 10 minutes: the webhook may still arrive')
  await db.query("update billing_checkouts set state='canceled' where id=$1", [young])
  const lost = await mkPending(30, 'cs_live_l')
  let rec = await rows('select * from billing_recovery_claim(5)')
  assert.deepEqual(rec.map(r => r.id), [lost]); assert.equal(rec[0].attempts, 1)
  assert.equal((await rows('select * from billing_recovery_claim(5)')).length, 0, 'leased')
  await one('select billing_recovery_finish($1,false) ok', [lost])
  assert.equal((await rows('select * from billing_recovery_claim(5)')).length, 0, 'backed off about 15 minutes')
  await db.query("update billing_checkouts set recover_next_at = now() - interval '1 minute' where id=$1", [lost])
  rec = await rows('select * from billing_recovery_claim(5)'); assert.equal(rec[0].attempts, 2)
  await one('select billing_recovery_finish($1,true) ok', [lost])
  assert.equal((await rows('select * from billing_recovery_claim(5)')).length, 0, 'done = never looked at again')
  await db.query("update billing_checkouts set state='canceled' where id=$1", [lost])
  const old = await mkPending(60 * 24 * 4, 'cs_live_o')
  assert.equal((await rows('select * from billing_recovery_claim(5)')).length, 0, 'older than 3 days: no longer recoverable (the session expired long ago)')
  await db.query("update billing_checkouts set state='canceled' where id=$1", [old])
  assert.equal((await rows('select * from billing_recovery_claim(5)')).length, 0)
  const hasSub = await mkPending(60, 'cs_live_s')
  await db.query("update billing_checkouts set state='canceled' where id=$1", [hasSub])

  // ---------- plan notification: defer keeps the attempt, sweep dead-letters a stuck last attempt
  const notify = async key => (await one(`insert into plan_notifications(shop_id,user_id,kind,dedupe_key) values($1,$2,'payment_failed',$3) returning id`, [healthy.shop, healthy.user, key])).id
  await db.exec('delete from plan_notifications') // the purchase notifications of the fixtures
  const n1 = await notify('k1')
  const [cl] = await rows('select * from claim_plan_notifications(5)')
  assert.equal(cl.id, n1); assert.equal(cl.attempts, 1)
  assert.equal((await one("select plan_notification_defer($1,$2, now() + interval '3 hours','daily quota') ok", [n1, crypto.randomUUID()])).ok, false, 'only the lease holder can defer')
  assert.equal((await one("select plan_notification_defer($1,$2, now() + interval '3 hours','daily quota') ok", [n1, cl.lease])).ok, true)
  let p = await one('select * from plan_notifications where id=$1', [n1])
  assert.deepEqual([p.email_state, p.email_attempts, p.email_lease], ['pending', 0, null], 'a deferred mail has lost no attempt')
  assert.equal((await rows('select * from claim_plan_notifications(5)')).length, 0, 'and is not due before the hold ends')
  // a mail whose worker died on the last attempt would stay "sending" for ever; the sweep moves it to failed
  const n2 = await notify('k2')
  await db.query("update plan_notifications set email_state='sending', email_attempts=5, email_lease=gen_random_uuid(), email_next_attempt_at=now()-interval '20 minutes' where id=$1", [n2])
  assert.equal((await one('select billing_email_sweep() n')).n, 1)
  p = await one('select * from plan_notifications where id=$1', [n2]); assert.equal(p.email_state, 'failed')
  assert.equal((await one('select billing_email_sweep() n')).n, 0, 'idempotent')

  // ---------- run log
  await db.exec("select billing_cron_record('reconcile','start'); select billing_cron_record('reconcile','ok','{\"checked\":2}'::jsonb)")
  await db.exec("select billing_cron_record('limits','start'); select billing_cron_record('limits','fail',null,'boom'); select billing_cron_record('limits','fail',null,'boom')")
  const runs = Object.fromEntries((await rows('select * from billing_cron_runs')).map(r => [r.task, r]))
  assert.equal(runs.reconcile.consecutive_failures, 0); assert.ok(runs.reconcile.last_success_at); assert.equal(Number(runs.reconcile.runs), 1)
  assert.equal(runs.limits.consecutive_failures, 2); assert.equal(runs.limits.last_error, 'boom')
  await assert.rejects(one("select billing_cron_record('evil','start')"), /check/)
  await assert.rejects(one("select billing_cron_record('limits','explode')"), /Invalid phase/)

  // ---------- health summary: aggregate counts only
  const hs = (await one('select billing_health_summary() h')).h
  assert.equal(hs.subscriptions.total, 8)
  assert.equal(hs.plan_notifications.failed_final, 1)
  assert.equal(hs.checkouts.pending_without_subscription, 0)
  assert.equal(hs.cron.limits.consecutive_failures, 2)
  assert.ok(!/@|fixture|cus_|sub_|cs_live/.test(JSON.stringify(hs)), 'no address, customer, subscription or session identifier in the summary')
  await db.query("update billing_subscriptions set current_period_end = now() - interval '3 hours' where checkout_id=$1", [healthy.checkout])
  assert.equal((await one('select billing_health_summary() h')).h.subscriptions.stale, 1)
  // inconsistency: a shop whose rights differ from the paid state
  await db.query("update shops set billing_live_plan_id='business' where id=$1", [healthy.shop])
  assert.equal((await one('select billing_health_summary() h')).h.subscriptions.inconsistent, 1)

  // ---------- expiry / renewal race: a reconcile that read Stripe BEFORE a renewal never undoes the renewal, and never shortens a paid term
  const racer = await mkSub(20)
  const t0 = clock + 1000
  const renewedEnd = now() + 60 * day
  const renew = { subscription: 'sub_20', customer: 'cus_20', status: 'active', item: 'si_20', price: 'price_build', price_plan: 'build', period_start: now(), period_end: renewedEnd,
    cancel_at_period_end: false, cancel_at: null, canceled_at: null, ended_at: null, pending_plan: null, pending_expires_at: null, schedule: null, scheduled_plan: null,
    scheduled_at: null, latest_invoice: 'in_20b', latest_invoice_status: 'paid', paid: { invoice: 'in_20b', created: 2000, plan: 'build', until: renewedEnd, amount: 499 }, observed_ms: t0 + 500 }
  await one('select apply_subscription_state($1,$2,$3,$4,$5,$6)', ['acct_fixture', 'evt_renew', 'invoice.paid', now(), racer.checkout, renew])
  const stale = { ...renew, status: 'past_due', period_end: now() + 30 * day, latest_invoice: 'in_20', latest_invoice_status: 'open', paid: null, observed_ms: t0 }
  const late = await one('select apply_subscription_state($1,$2,$3,$4,$5,$6) r', ['acct_fixture', 'reconcile:sub_20:' + t0, 'reconcile', now(), racer.checkout, stale])
  assert.equal(late.r.fresh, false)
  const after = await row(racer.checkout)
  assert.equal(after.status, 'active', 'the older read did not overwrite the renewal')
  assert.ok(Math.abs(new Date(after.paid_until).getTime() / 1000 - renewedEnd) < 2, 'paid term not shortened')
  assert.equal((await one('select billing_live_plan_id p from shops where id=$1', [racer.shop])).p, 'build')

  // ---------- nothing above changed a right; privileges are service_role only
  const sh = await one('select billing_live_plan_id p from shops where id=$1', [pending.shop])
  assert.equal(sh.p, 'build', 'the pending upgrade never granted anything')
  assert.equal((await one('select started_at from plan_transition')).started_at, null, 'the grace period is not started')
  for (const fn of ['billing_reconcile_claim(integer,timestamptz)', 'billing_recovery_claim(integer,timestamptz)', 'billing_health_summary(timestamptz)',
    'billing_cron_record(text,text,jsonb,text,timestamptz)', 'plan_notification_defer(uuid,uuid,timestamptz,text)', 'billing_email_sweep(timestamptz)']) {
    assert.equal((await one('select has_function_privilege($1,$2,$3) a, has_function_privilege($4,$2,$3) b, has_function_privilege($5,$2,$3) c',
      ['anon', 'public.' + fn, 'EXECUTE', 'authenticated', 'service_role'])).c, true, fn)
    const x = await one('select has_function_privilege($1,$2,$3) a, has_function_privilege($4,$2,$3) b', ['anon', 'public.' + fn, 'EXECUTE', 'authenticated'])
    assert.deepEqual([x.a, x.b], [false, false], fn + ' is not callable by anon or authenticated')
  }
  assert.equal((await one("select has_table_privilege('authenticated','public.billing_cron_runs','SELECT') a")).a, false)
  assert.equal((await one("select relrowsecurity r from pg_class where oid='public.billing_cron_runs'::regclass")).r, true)
})
