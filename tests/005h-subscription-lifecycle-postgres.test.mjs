import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'

// Mission 005H: the subscription lifecycle SQL (005h-01) on the same Production-faithful PostgreSQL baseline as 005G (004c-01 .. 005g-03).
// It drives apply_subscription_state() with the data the server builds from Stripe objects and checks: no right without a paid invoice,
// duplicate and late events, upgrade (pending payment, failure, success), exactly one change in flight, a downgrade at period end with the
// seller's choice of listings, cancelling a scheduled downgrade, renewal, failed renewal and recovery, cancel at period end and resume, the end
// of the subscription, re-purchase, moderation preserved on reactivation, the daily cycle, notifications and privileges.
const file = name => new URL('../supabase/' + name, import.meta.url)
const baseline = ['001_initial', '003_stripe_billing', '004_admin_and_lifecycle', '005_stripe_connect', '007_requests',
  '011_order_phone', '012_order_items', '013_plan_starts_at', '015_credits_and_promotions']
const files = baseline.map(name => file('migrations/' + name + '.sql'))

test('005H subscription lifecycle on a Production-faithful PostgreSQL baseline', {
  skip: files.every(f => existsSync(f)) ? false : 'requires the project’s private baseline migrations',
}, async t => {
  const db = new PGlite()
  t.after(() => db.close())
  const one = async (q, args) => (await db.query(q, args)).rows[0]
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
  // the guard refuses any other database
  await db.exec("set printingbg.supabase_project_ref='other'")
  await assert.rejects(db.exec(prod('005h-01-subscription-lifecycle')), /verified Production project/)
  await db.exec("rollback; set printingbg.supabase_project_ref='gyzjiwuaczfjrkztwjzm'")

  assert.equal((await one('select billing_platform() p')).p, 'acct_fixture')
  assert.equal((await one('select count(*)::int n from billing_subscriptions')).n, 0, 'the migration creates no subscription')
  assert.equal((await one('select started_at from plan_transition')).started_at, null, 'the grace period is not started')

  const { id: seller } = await one("insert into auth.users(email) values('seller@fixture.invalid') returning id")
  const { id: other } = await one("insert into auth.users(email) values('other@fixture.invalid') returning id")
  const { id: shop } = await one("insert into shops(owner_id,name,slug,plan_id) values($1,'S','s','free') returning id", [seller])
  await one("insert into shops(owner_id,name,slug,plan_id) values($1,'O','o','free') returning id", [other])
  let age = 1000
  const mk = async (n, active = true) => (await one(
    `insert into listings(shop_id,title,price,quantity,currency,is_active,created_at) values($1,$2,5,3,'EUR',$3,now()-($4||' minutes')::interval) returning id`,
    [shop, n, active, String(age--)])).id
  const cap = async () => (await one('select cap_value from shop_current_cap($1)', [shop])).cap_value
  const active = async () => (await one('select count(*)::int n from listings where shop_id=$1 and is_active', [shop])).n
  const shopRow = () => one('select billing_live_plan_id p, stripe_live_subscription_id s, stripe_live_customer_id c, billing_live_plan_until u from shops where id=$1', [shop])
  const subRow = sub => one('select * from billing_subscriptions where subscription=$1', [sub])
  const kinds = async () => (await db.query('select kind from plan_notifications where shop_id=$1 order by id', [shop])).rows.map(r => r.kind)
  for (let i = 0; i < 8; i++) await mk('L' + i)

  const checkout = async (plan, price, amount, customer = 'cus_1') => (await one(
    `insert into billing_checkouts(user_id,shop_id,kind,customer,plan_id,price_id,amount,payload,session_id)
     values($1,$2,'subscription',$3,$4,$5,$6,'{}',$7) returning id`,
    [seller, shop, customer, plan, price, amount, 'cs_live_' + Math.random().toString(36).slice(2)])).id
  const now = () => Math.floor(Date.now() / 1000)
  const day = 86400
  let clock = Date.now()
  let evt = 0
  const base = sub => ({ subscription: sub, customer: 'cus_1', status: 'active', item: 'si_' + sub, price: 'price_build', price_plan: 'build',
    period_start: now(), period_end: now() + 30 * day, cancel_at_period_end: false, cancel_at: null, canceled_at: null, ended_at: null,
    pending_plan: null, pending_expires_at: null, schedule: null, scheduled_plan: null, scheduled_at: null,
    latest_invoice: 'in_first', latest_invoice_status: 'paid', paid: null })
  let current = {}
  const apply = async (ref, over = {}, type = 'customer.subscription.updated', event = 'evt_' + ++evt, observed = ++clock) => {
    current = { ...current, ...over, observed_ms: observed }
    return (await one('select apply_subscription_state($1,$2,$3,$4,$5,$6) r', ['acct_fixture', event, type, now(), ref, current])).r
  }
  const paidInvoice = (invoice, created, plan, until) => ({ invoice, created, plan, until, amount: 100 })

  // ---------- purchase: nothing before the first paid invoice
  const c1 = await checkout('build', 'price_build', 499)
  current = base('sub_1')
  await apply(c1, { status: 'incomplete', latest_invoice_status: 'open' }, 'checkout.session.completed')
  assert.equal((await shopRow()).p, null, 'an incomplete subscription (unpaid first invoice) entitles nothing')
  assert.equal((await subRow('sub_1')).plan_id, null)
  assert.equal((await one('select state from billing_checkouts where id=$1', [c1])).state, 'pending')

  const end1 = now() + 30 * day
  let r = await apply(c1, { status: 'active', period_end: end1, paid: paidInvoice('in_1', 1000, 'build', end1) }, 'invoice.paid')
  assert.equal(r.plan, 'build')
  assert.deepEqual(await shopRow().then(x => [x.p, x.s, x.c]), ['build', 'sub_1', 'cus_1'])
  assert.equal((await one('select state from billing_checkouts where id=$1', [c1])).state, 'paid')
  assert.equal(await cap(), 10)
  assert.deepEqual(await kinds(), ['purchase_ok'])

  // duplicate event id: nothing is applied twice
  r = await apply(c1, { status: 'past_due' }, 'invoice.paid', 'evt_1')
  assert.equal(r.duplicate, true)
  assert.equal((await subRow('sub_1')).status, 'active')

  // a state read EARLIER never overwrites a state read later (late webhook)
  r = await apply(c1, { status: 'past_due' }, 'customer.subscription.updated', 'evt_late', clock - 50)
  assert.equal(r.fresh, false)
  assert.equal((await subRow('sub_1')).status, 'active', 'a late event cannot change the current state')
  current.status = 'active'

  // the binding is verified: wrong customer, wrong platform, a different subscription id
  await assert.rejects(one('select apply_subscription_state($1,$2,$3,$4,$5,$6)', ['acct_fixture', 'evt_x1', 't', now(), c1, { ...current, customer: 'cus_evil' }]), /Invalid billing binding/)
  await assert.rejects(one('select apply_subscription_state($1,$2,$3,$4,$5,$6)', ['acct_other', 'evt_x2', 't', now(), c1, current]), /Invalid billing binding/)
  await assert.rejects(one('select apply_subscription_state($1,$2,$3,$4,$5,$6)', ['acct_fixture', 'evt_x3', 't', now(), c1, { ...current, subscription: 'sub_other' }]), /Invalid billing binding/)

  // ---------- upgrade that is NOT paid: pending update, then it expires; the plan stays Build
  const attempt = () => crypto.randomUUID()
  const quote = (kind, plan, price, a = attempt(), amount = 300) => one(
    'select billing_change_quote($1,$2,$3,$4,$5,$6,$7,$8,$9) id', [seller, kind, plan, price, a, now(), amount, 990, new Date(end1 * 1000).toISOString()]).then(x => x.id)
  const claim = id => one('select billing_change_claim($1,$2) c', [seller, id]).then(x => x.c)
  const result = (id, state, invoice = null, schedule = null) => db.query('select billing_change_result($1,$2,$3,$4,$5)', [id, state, invoice, schedule, null])
  const change = id => one('select * from billing_plan_changes where id=$1', [id])

  await assert.rejects(quote('upgrade', 'build', 'price_build'), /по-висок/)
  await assert.rejects(quote('downgrade', 'pro', 'price_pro'), /по-нисък/)
  const fixedAttempt = attempt()
  const up1 = await quote('upgrade', 'pro', 'price_pro', fixedAttempt)
  assert.equal(await quote('upgrade', 'pro', 'price_pro', fixedAttempt), up1, 'the same attempt (double click) gives the same quote')
  await assert.rejects(one('select billing_change_claim($1,$2)', [other, up1]), /Not found/, 'only the owner can confirm')
  assert.equal((await claim(up1)).claimed, true)
  assert.equal((await claim(up1)).claimed, false, 'a second confirmation never calls Stripe again')
  // a concurrent second change is refused while the first is in flight
  const up2 = await quote('upgrade', 'business', 'price_biz')
  await assert.rejects(claim(up2), /Вече има смяна/)
  await result(up1, 'pending_payment', 'in_up1')
  assert.equal((await subRow('sub_1')).pending_plan_id, 'pro')
  await apply(c1, { pending_plan: 'pro', pending_expires_at: now() + 23 * 3600, latest_invoice: 'in_up1', latest_invoice_status: 'open' }, 'invoice.payment_action_required')
  assert.equal((await shopRow()).p, 'build', 'an unpaid upgrade (3D Secure pending) gives no right')
  assert.equal(await cap(), 10)
  await assert.rejects(quote('upgrade', 'business', 'price_biz'), /доплащане/, 'no new change while a payment is pending')
  await apply(c1, { pending_plan: null, pending_expires_at: null, latest_invoice_status: 'void' }, 'customer.subscription.pending_update_expired')
  assert.equal((await change(up1)).state, 'failed', 'the expired pending update fails the change')
  assert.equal((await shopRow()).p, 'build', 'after a failed upgrade the old plan stays unchanged')

  // ---------- upgrade Build -> Business, paid (proration invoice, same period end)
  const up3 = await quote('upgrade', 'business', 'price_biz')
  await claim(up3)
  r = await apply(c1, { price: 'price_biz', price_plan: 'business', latest_invoice: 'in_up3', latest_invoice_status: 'paid',
    paid: paidInvoice('in_up3', 1000, 'business', end1) }, 'invoice.paid') // same second as in_1 (Stripe test clock)
  assert.equal(r.plan, 'business')
  await result(up3, 'applied', 'in_up3')
  assert.equal((await change(up3)).state, 'applied')
  assert.equal((await shopRow()).p, 'business')
  assert.equal(await cap(), null, 'Business = unlimited')
  assert.ok((await kinds()).includes('upgrade_ok'), 'the upgrade notice follows the paid right')
  assert.equal((await subRow('sub_1')).paid_until.getTime(), end1 * 1000, 'an upgrade does not move the period')
  // an old invoice delivered late cannot take the plan back
  await apply(c1, { paid: paidInvoice('in_1', 1000, 'build', end1) }, 'invoice.paid')
  assert.equal((await shopRow()).p, 'business', 'an older paid invoice never replaces a newer one')
  current.paid = paidInvoice('in_up3', 1000, 'business', end1)
  for (let i = 8; i < 30; i++) await mk('L' + i)
  assert.equal(await active(), 30)

  // ---------- downgrade Business -> Build Pro at period end; the seller keeps what is paid until then
  const down1 = await quote('downgrade', 'pro', 'price_pro', attempt(), 0)
  await claim(down1)
  await result(down1, 'scheduled', null, 'sub_sched_1')
  let s = await subRow('sub_1')
  assert.deepEqual([s.scheduled_plan_id, s.schedule_id], ['pro', 'sub_sched_1'])
  assert.equal((await shopRow()).p, 'business', 'the paid plan stays until the end of the period')
  const note = await one("select payload from plan_notifications where shop_id=$1 and kind='downgrade_scheduled'", [shop])
  assert.equal(note.payload.affected, 5, '30 active listings, Build Pro allows 25')
  await apply(c1, { schedule: 'sub_sched_1', scheduled_plan: 'pro', scheduled_at: end1 }, 'subscription_schedule.updated')
  await assert.rejects(quote('upgrade', 'business', 'price_biz'), /по-висок|насроченото/)
  // the seller picks the 25 to keep (the oldest 25 here, to differ from the default "newest first")
  const all = (await db.query('select id from listings where shop_id=$1 order by created_at', [shop])).rows.map(x => x.id)
  await assert.rejects(db.query('select billing_keep_choose($1,$2)', [seller, all]), /повече/)
  await assert.rejects(db.query('select billing_keep_choose($1,$2)', [other, all.slice(0, 2)]), /Няма насрочена/)
  await db.query('select billing_keep_choose($1,$2)', [seller, all.slice(0, 25)])

  // cancel the scheduled downgrade (Stripe released the schedule), then schedule it again
  assert.equal((await one('select billing_downgrade_canceled($1,$2) n', [seller, 'sub_sched_1'])).n, 1)
  assert.equal((await change(down1)).state, 'canceled')
  await apply(c1, { schedule: null, scheduled_plan: null, scheduled_at: null }, 'subscription_schedule.released')
  assert.equal((await subRow('sub_1')).scheduled_plan_id, null)
  const down2 = await quote('downgrade', 'pro', 'price_pro', attempt(), 0)
  await claim(down2)
  await result(down2, 'scheduled', null, 'sub_sched_2')
  await apply(c1, { schedule: 'sub_sched_2', scheduled_plan: 'pro', scheduled_at: end1 }, 'subscription_schedule.updated')
  await db.query('select billing_keep_choose($1,$2)', [seller, all.slice(0, 25)])
  // reminder 7 days before (daily cycle), once; not earlier
  assert.equal((await one('select billing_lifecycle_cycle($1) r', [new Date((end1 - 8 * day) * 1000).toISOString()])).r.reminders, 0, 'no reminder 8 days before')
  const soon = new Date((end1 - 6 * day) * 1000).toISOString()
  assert.equal((await one('select billing_lifecycle_cycle($1) r', [soon])).r.reminders, 1)
  assert.equal((await one('select billing_lifecycle_cycle($1) r', [soon])).r.reminders, 0, 'the reminder is sent once')

  // Stripe's real order at the phase change (seen in the Sandbox E2E): the subscription moves to the new price and period first, while the
  // renewal invoice is not paid yet. The downgrade took effect in Stripe; it must not be read as cancelled, and no right changes yet.
  const end2 = end1 + 30 * day
  r = await apply(c1, { price: 'price_pro', price_plan: 'pro', period_start: end1, period_end: end2, schedule: null, scheduled_plan: null,
    scheduled_at: null, latest_invoice: 'in_2', latest_invoice_status: 'draft' }, 'customer.subscription.updated')
  assert.equal((await change(down2)).state, 'applied', 'the price switched at the scheduled date: the downgrade is applied, not cancelled')
  assert.equal(r.plan, 'business', 'the right still follows the last paid invoice')

  // renewal at period end on the lower price: the downgrade takes effect, 5 listings are hidden (not deleted), the chosen 25 stay
  r = await apply(c1, { price: 'price_pro', price_plan: 'pro', period_start: end1, period_end: end2, schedule: null, scheduled_plan: null,
    scheduled_at: null, latest_invoice: 'in_2', paid: paidInvoice('in_2', 3000, 'pro', end2) }, 'invoice.paid')
  assert.deepEqual([r.plan, r.hidden], ['pro', 5])
  assert.equal((await change(down2)).state, 'applied')
  assert.equal(await cap(), 25)
  assert.equal(await active(), 25)
  const keptActive = (await db.query('select id from listings where shop_id=$1 and is_active order by created_at', [shop])).rows.map(x => x.id)
  assert.deepEqual(keptActive, all.slice(0, 25), "the seller's choice is respected")
  assert.equal((await one("select count(*)::int n from listings where shop_id=$1 and hidden_reason='plan_limit'", [shop])).n, 5)
  assert.equal((await one('select count(*)::int n from listings where shop_id=$1', [shop])).n, 30, 'nothing is deleted')
  // moderation: one hidden listing is flagged by a moderator; no later reactivation may publish it
  const flagged = all[29]
  await db.query("update listings set moderation_status='flagged' where id=$1", [flagged])

  // a downgrade scheduled less than 7 days before it takes effect: the reminder goes out right away, once (the daily cycle does not repeat it)
  const near = new Date((now() + 5 * day) * 1000).toISOString()
  const down3 = (await one('select billing_change_quote($1,$2,$3,$4,$5,$6,$7,$8,$9) id', [seller, 'downgrade', 'build', 'price_build', attempt(), now(), 0, 499, near])).id
  await claim(down3)
  const remindersBefore = (await one("select count(*)::int n from plan_notifications where shop_id=$1 and kind='downgrade_reminder'", [shop])).n
  await result(down3, 'scheduled', null, 'sub_sched_3')
  assert.equal((await one("select count(*)::int n from plan_notifications where shop_id=$1 and kind='downgrade_reminder'", [shop])).n, remindersBefore + 1, 'immediate warning')
  assert.equal((await one('select billing_lifecycle_cycle($1) r', [new Date().toISOString()])).r.reminders, 0, 'the daily cycle does not repeat it')

  // ---------- failed renewal keeps the paid term; recovery
  r = await apply(c1, { status: 'past_due', latest_invoice: 'in_3', latest_invoice_status: 'open' }, 'invoice.payment_failed')
  assert.equal((await shopRow()).p, 'pro')
  assert.equal(await cap(), 25, 'a failed payment does not cut the already paid period')
  await apply(c1, {}, 'invoice.payment_failed', 'evt_retry_' + evt)
  assert.equal((await one("select count(*)::int n from plan_notifications where shop_id=$1 and kind='payment_failed'", [shop])).n, 1, 'one notice per failed invoice')
  const end3 = end2 + 30 * day
  r = await apply(c1, { status: 'active', period_start: end2, period_end: end3, latest_invoice_status: 'paid', paid: paidInvoice('in_3', 4000, 'pro', end3) }, 'invoice.paid')
  assert.equal((await subRow('sub_1')).paid_until.getTime(), end3 * 1000)
  assert.ok((await kinds()).includes('payment_recovered'))

  // ---------- cancel at period end, resume, cancel again, final end
  await apply(c1, { cancel_at_period_end: true, cancel_at: end3 })
  assert.ok((await kinds()).includes('subscription_expiring'))
  await apply(c1, { cancel_at_period_end: false, cancel_at: null })
  assert.equal((await subRow('sub_1')).cancel_at_period_end, false, 'resume')
  assert.equal((await shopRow()).p, 'pro')
  await apply(c1, { cancel_at_period_end: true, cancel_at: end3 })
  r = await apply(c1, { status: 'canceled', ended_at: now(), canceled_at: now() }, 'customer.subscription.deleted')
  assert.equal(r.status, 'canceled')
  assert.equal((await shopRow()).s, null, 'the subscription binding is cleared on the shop')
  assert.equal(await cap(), 10, 'back to the legacy/Free right; nothing deleted')
  assert.equal(await active(), 10)
  assert.equal((await one('select state from billing_checkouts where id=$1', [c1])).state, 'canceled')
  assert.ok((await kinds()).includes('subscription_canceled'))
  // a late "active" state of the ended subscription cannot bring the rights back
  await apply(c1, { status: 'active', ended_at: null }, 'customer.subscription.updated', 'evt_old_active', clock - 1000)
  assert.equal((await subRow('sub_1')).status, 'canceled')
  assert.equal((await shopRow()).s, null)

  // ---------- re-purchase after the end (a new checkout and a new subscription; history kept)
  const c2 = await checkout('business', 'price_biz', 2490)
  current = { ...base('sub_2'), price: 'price_biz', price_plan: 'business' }
  await apply(c2, { status: 'incomplete' }, 'checkout.session.completed')
  const end4 = now() + 30 * day
  r = await apply(c2, { status: 'active', period_end: end4, paid: paidInvoice('in_4', 5000, 'business', end4) }, 'invoice.paid')
  assert.equal(r.plan, 'business')
  assert.deepEqual(await shopRow().then(x => [x.p, x.s]), ['business', 'sub_2'])
  assert.equal(r.reactivated, 19, 'hidden listings come back, except the flagged one')
  assert.equal((await one('select is_active from listings where id=$1', [flagged])).is_active, false, 'moderation is preserved')
  assert.equal((await one('select count(*)::int n from billing_subscriptions where user_id=$1', [seller])).n, 2, 'history is kept')
  // a second current subscription for the same user is impossible
  await assert.rejects(checkout('pro', 'price_pro', 990))

  // ---------- the daily safety net: a term that lapsed without a final event loses its right by date and the cycle applies the limit
  await db.query("update billing_subscriptions set paid_until = now() - interval '1 hour' where subscription='sub_2'")
  await db.query("update shops set billing_live_plan_until = now() - interval '1 hour' where id=$1", [shop])
  assert.equal(await cap(), 10)
  const cycle = (await one('select billing_lifecycle_cycle() r')).r
  assert.equal(cycle.hidden, 19)
  assert.equal(await active(), 10)

  // ---------- privileges: nothing of this is reachable for anon/authenticated
  for (const [fn, sig] of [['apply_subscription_state', '(text,text,text,bigint,uuid,jsonb)'], ['billing_change_claim', '(uuid,uuid)'],
    ['billing_change_quote', '(uuid,text,text,text,uuid,bigint,integer,integer,timestamptz)'], ['billing_keep_choose', '(uuid,uuid[])'],
    ['billing_enforce_shop_limit', '(uuid)'], ['billing_lifecycle_cycle', '(timestamptz)']]) {
    for (const role of ['anon', 'authenticated']) {
      assert.equal((await one(`select has_function_privilege($1, 'public.${fn}${sig}', 'EXECUTE') x`, [role])).x, false, `${role} ${fn}`)
    }
  }
  for (const table of ['billing_subscriptions', 'billing_plan_changes']) {
    assert.equal((await one(`select has_table_privilege('authenticated', 'public.${table}', 'SELECT') x`)).x, false)
    assert.equal((await one(`select relrowsecurity x from pg_class where oid='public.${table}'::regclass`)).x, true)
  }

  // ---------- the non-destructive rollback keeps the data
  await db.exec(prod('005h-rollback'))
  assert.equal((await one('select count(*)::int n from billing_subscriptions')).n, 2, 'rollback keeps the financial history')
  assert.equal((await one("select to_regprocedure('public.apply_subscription_state(text,text,text,bigint,uuid,jsonb)') p")).p, null)
})
