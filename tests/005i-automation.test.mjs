import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { createHash, timingSafeEqual } from 'node:crypto'
import Stripe from 'stripe'
import ts from 'typescript'

// Mission 005I-C. Deterministic unit tests (MOCKS: fake database client, fake Stripe client, fake mail transport; no network, no real mail).
// The real PostgreSQL behaviour of the new SQL is covered by 005i-automation-postgres.test.mjs, the real Stripe/Resend paths by the Sandbox run.
function load(file, modules = {}, env = {}) {
  const code = ts.transpileModule(readFileSync(new URL('../src/' + file + '.ts', import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  const exports = {}
  runInNewContext(code, { exports, Buffer, URL, Date, console: { error() {}, warn() {}, info() {}, log() {} }, process: { env }, require: name => {
    assert.ok(name in modules, 'unexpected import ' + name)
    return modules[name]
  } }, { filename: file })
  return exports
}
const NextResponse = { json: (body, init = {}) => ({ body, status: init.status ?? 200, headers: init.headers ?? {} }) }
const SECRET = 'x'.repeat(40)
const req = (auth, url = 'https://x.test/api/cron/t') => ({ url, headers: { get: k => (k.toLowerCase() === 'authorization' ? auth : null) } })
const gateWith = env => load('lib/cron/auth', { 'node:crypto': { createHash, timingSafeEqual }, 'next/server': { NextResponse } }, env).cronGate

test('cron gate: fail-closed, 404 when off, 401 when not authorised, constant-time, never cached', () => {
  const on = gateWith({ CRON_SECRET: SECRET })
  assert.equal(on(req('Bearer ' + SECRET), { enabled: true }) ?? null, null, 'valid secret on an enabled route passes')
  assert.equal(on(req('Bearer ' + SECRET)), null)
  assert.equal(on(req('Bearer wrong'), { enabled: true }).status, 401)
  assert.equal(on(req(null), { enabled: true }).status, 401)
  assert.equal(on(req('Bearer ' + SECRET + 'x'), { enabled: true }).status, 401, 'a longer value is refused without throwing')
  assert.equal(on(req('Bearer ' + SECRET), { enabled: false }).status, 404, 'flag off = 404 even with a valid secret')
  assert.equal(on(req('Bearer wrong'), { enabled: false }).status, 404, 'flag off reveals nothing about the secret')
  const refused = on(req('Bearer wrong'), { enabled: true })
  assert.equal(refused.headers['Cache-Control'], 'no-store')
  assert.ok(!JSON.stringify(refused).includes(SECRET))
  assert.equal(gateWith({})(req('Bearer '), { enabled: true }).status, 404, 'missing secret = off')
  assert.equal(gateWith({ CRON_SECRET: 'short' })(req('Bearer short'), { enabled: true }).status, 404, 'a short secret is never accepted')
  // legacy contract (expire-plans): no flag, missing secret is 401
  assert.equal(gateWith({})(req('Bearer '), { legacy: true }).status, 401)
  assert.equal(gateWith({ CRON_SECRET: SECRET })(req('Bearer nope'), { legacy: true }).status, 401)
  assert.equal(gateWith({ CRON_SECRET: SECRET })(req('Bearer ' + SECRET), { legacy: true }), null)
})

const delivery = load('lib/email-delivery')
test('mail errors: quota and rate limits defer, validation is permanent, everything else retries; recipient guard', () => {
  const now = new Date('2026-12-16T21:30:00Z')
  const daily = delivery.classifySendError({ statusCode: 429, name: 'daily_quota_exceeded' }, now)
  assert.ok(daily instanceof delivery.MailDeferred)
  assert.equal(daily.until.toISOString(), '2026-12-17T00:05:00.000Z', 'a daily quota waits for the next UTC day')
  assert.equal(delivery.classifySendError({ statusCode: 429, name: 'rate_limit_exceeded' }, now).until.getTime() - now.getTime(), 120000)
  assert.equal(delivery.classifySendError({ statusCode: 429, name: 'monthly_quota_exceeded' }, now).until.getTime() - now.getTime(), 6 * 3600000)
  assert.ok(delivery.classifySendError({ statusCode: 422, name: 'validation_error' }, now) instanceof delivery.MailPermanent)
  const transient = delivery.classifySendError({ statusCode: 500, name: 'application_error' }, now)
  assert.ok(!(transient instanceof delivery.MailDeferred) && !(transient instanceof delivery.MailPermanent))
  assert.equal(delivery.recipientAllowed('a@x.test', {}), true, 'no allowlist = no restriction')
  assert.equal(delivery.recipientAllowed('a@x.test', { PRINTINGBG_EMAIL_ALLOWLIST: ' ' }), true)
  assert.equal(delivery.recipientAllowed('Owner@X.test', { PRINTINGBG_EMAIL_ALLOWLIST: 'owner@x.test, b@x.test' }), true)
  assert.equal(delivery.recipientAllowed('customer@x.test', { PRINTINGBG_EMAIL_ALLOWLIST: 'owner@x.test' }), false)
})

// ---------- plan notification worker with a fake database
function fakeDb(jobs, profiles) {
  const calls = { finish: [], defer: [] }
  return { calls, db: {
    rpc: (name, args) => {
      const done = (data) => Object.assign(Promise.resolve({ data, error: null }), { throwOnError: () => Promise.resolve({ data, error: null }) })
      if (name === 'claim_plan_notifications') return done(jobs)
      if (name === 'finish_plan_notification') { calls.finish.push(args); return done(true) }
      if (name === 'plan_notification_defer') { calls.defer.push(args); return done(true) }
      throw new Error('unexpected rpc ' + name)
    },
    from: () => ({ select: () => ({ eq: (_c, id) => ({ maybeSingle: async () => ({ data: profiles[id] ?? null }) }) }) }),
  } }
}
const notifications = (env) => load('lib/plans/notifications', {
  '../email-delivery': { ...delivery, recipientAllowed: to => delivery.recipientAllowed(to, env) }, '@supabase/supabase-js': {}, '@/lib/email-budget': { sendWithBudget: (_o, send) => send() }, '@/lib/cache-sync': { syncPublicListings() {} },
  '@/lib/plans/catalog': { catalogPlan: () => ({ id: 'build', name: 'Build', maxListings: 10 }) },
}, env)
const job = (n) => ({ id: 'n' + n, shop_id: 's', user_id: 'u' + n, kind: 'payment_failed', payload: {}, lease: 'l' + n, attempts: 1 })
const people = { u1: { email: 'one@x.test' }, u2: { email: 'two@x.test' }, u3: { email: 'three@x.test' } }

test('plan e-mail worker: quota defers the rest of the batch without using attempts; permanent errors dead-letter; transient ones retry', async () => {
  const live = { STRIPE_MODE: 'live', PRINTINGBG_PLAN_NOTIFICATIONS: 'true' }
  const sent = []
  let calls = 0
  const { db, calls: c } = fakeDb([job(1), job(2), job(3)], people)
  const report = await notifications(live).drainPlanNotifications(db, { limit: 3, transport: undefined === 1 ? 0 : async m => { sent.push(m.to); if (++calls === 2) throw delivery.classifySendError({ statusCode: 429, name: 'daily_quota_exceeded' }, new Date('2026-12-16T10:00:00Z')) } })
    .catch(e => e)
  // the worker refuses a transport in Live (mode mismatch): proves the production path cannot be driven by a test transport
  assert.match(String(report.message ?? report), /mode mismatch/)
  const sandbox = { STRIPE_MODE: 'sandbox' }
  const r = await notifications(sandbox).drainPlanNotifications(db, { limit: 3, transport: async m => { sent.push(m.to); if (++calls === 2) throw delivery.classifySendError({ statusCode: 429, name: 'daily_quota_exceeded' }, new Date('2026-12-16T10:00:00Z')) } })
  assert.equal(r.testSent, 1); assert.equal(r.deferred, 2); assert.equal(r.claimed, 3)
  assert.deepEqual(sent, ['one@x.test', 'two@x.test'], 'after the quota error the third recipient is not even tried')
  assert.equal(c.defer.length, 2); assert.equal(c.defer[0].p_until, '2026-12-17T00:05:00.000Z')
  assert.equal(c.finish.length, 1)

  // permanent and transient
  const b = fakeDb([job(1), job(2)], people)
  let k = 0
  const r2 = await notifications(sandbox).drainPlanNotifications(b.db, { transport: async () => { if (++k === 1) throw new delivery.MailPermanent('rejected'); throw new Error('network') } })
  assert.deepEqual([r2.failed, r2.retry], [1, 1])
  assert.deepEqual(b.calls.finish.map(x => x.p_result), ['failed', 'retry'])
})

test('recipient guard: while an allowlist is set only the owner address can be mailed; others are held, never sent, never marked sent or failed', async () => {
  const sent = []
  const { db, calls } = fakeDb([job(1), job(2)], people)
  const worker = notifications({ STRIPE_MODE: 'sandbox', PRINTINGBG_EMAIL_ALLOWLIST: 'two@x.test' })
  const r = await worker.drainPlanNotifications(db, { transport: async m => { sent.push(m.to) } })
  assert.deepEqual(sent, ['two@x.test'])
  assert.equal(r.deferred, 1); assert.equal(r.testSent, 1)
  assert.equal(calls.defer[0].p_reason, 'recipient guard')
  assert.equal(calls.finish.some(f => f.p_id === 'n1'), false, 'the held mail is not finished at all')
})

test('paid-order e-mail worker: same deferral, guard and dead-letter rules; Live path needs the flag', async () => {
  const email = { renderPaidOrderEmail: () => ({ to: 'b@x.test' }), sendPaidOrderEmail: async () => {} }
  const worker = load('lib/billing/paid-email-outbox', { '@/lib/email': email, '@/lib/email-delivery': delivery, '@supabase/supabase-js': {} }, { STRIPE_MODE: 'sandbox' })
  const jobs = [1, 2, 3].map(n => ({ order_id: 'o' + n, audience: 'buyer', lease: 'l' + n, payload: { to: `p${n}@x.test`, orderId: 'o' + n } }))
  const log = { finish: [], defer: [] }
  const db = { rpc: (name, a) => {
    const r = data => Object.assign(Promise.resolve({ data, error: null }), { throwOnError: () => Promise.resolve({ data, error: null }) })
    if (name === 'claim_order_emails') return r(jobs)
    if (name === 'finish_order_email') { log.finish.push(a); return r(true) }
    if (name === 'order_email_defer') { log.defer.push(a); return r(true) }
    throw new Error(name)
  } }
  let n = 0
  const rep = await worker.drainPaidEmails(db, { testTransport: async () => { if (++n === 2) throw delivery.classifySendError({ statusCode: 429, name: 'rate_limit_exceeded' }) } })
  assert.deepEqual([rep.testSent, rep.deferred, rep.retry, rep.failed], [1, 2, 0, 0])
  assert.equal(log.finish.length, 1); assert.equal(log.defer.length, 2)
  await assert.rejects(worker.drainPaidEmails(db), /mode mismatch/)
})

// ---------- health
const health = load('lib/billing/health')
test('financial health: unavailable / healthy / warning / critical from aggregate counts only', () => {
  assert.equal(health.evaluateHealth(null, {}).status, 'unavailable')
  const clean = { plan_notifications: {}, order_emails: {}, subscriptions: { total: 3 }, checkouts: {}, cron: {} }
  assert.equal(health.evaluateHealth(clean, {}).status, 'healthy')
  assert.equal(health.evaluateHealth({ ...clean, plan_notifications: { failed_final_24h: 1 } }, {}).status, 'warning')
  assert.equal(health.evaluateHealth({ ...clean, plan_notifications: { failed_final_24h: 6 } }, {}).status, 'critical')
  assert.equal(health.evaluateHealth({ ...clean, order_emails: { oldest_pending_seconds: 2000 } }, {}).status, 'warning')
  assert.equal(health.evaluateHealth({ ...clean, order_emails: { stuck_leases: 1 } }, {}).status, 'critical')
  assert.equal(health.evaluateHealth({ ...clean, subscriptions: { inconsistent: 1 } }, {}).status, 'critical')
  assert.equal(health.evaluateHealth({ ...clean, subscriptions: { stale: 2 } }, {}).status, 'warning')
  assert.equal(health.evaluateHealth({ ...clean, subscriptions: { oldest_due_seconds: 9000 } }, {}).status, 'critical')
  assert.equal(health.evaluateHealth({ ...clean, checkouts: { recovery_exhausted: 1 } }, {}).status, 'critical')
  assert.equal(health.evaluateHealth({ ...clean, cron: { webhook: { consecutive_failures: 4 } } }, {}).status, 'critical')
  const text = JSON.stringify(health.evaluateHealth({ ...clean, plan_notifications: { failed_final_24h: 1 } }, {}))
  assert.ok(!/@|cus_|sub_|pi_|in_/.test(text), 'the report carries no address or Stripe identifier')
  // scheduled tasks are only judged when their feature is on
  const off = health.evaluateHealth({ ...clean, cron: {} }, {})
  assert.equal(off.status, 'healthy')
  const env = { PRINTINGBG_BILLING_LIFECYCLE: 'true' }
  assert.deepEqual(Object.keys(health.expectedTasks(env)).sort(), ['limits', 'reconcile'])
  assert.equal(health.evaluateHealth({ ...clean, cron: {} }, env).status, 'warning', 'enabled but never ran')
  const ok = { runs: 5, last_success_age_s: 300, consecutive_failures: 0 }
  assert.equal(health.evaluateHealth({ ...clean, cron: { reconcile: ok, limits: ok } }, env).status, 'healthy')
  assert.equal(health.evaluateHealth({ ...clean, cron: { reconcile: { ...ok, last_success_age_s: 4000 }, limits: ok } }, env).status, 'warning')
  assert.equal(health.evaluateHealth({ ...clean, cron: { reconcile: { ...ok, last_success_age_s: 20000 }, limits: ok } }, env).status, 'critical')
  assert.equal(health.evaluateHealth({ ...clean, cron: { reconcile: { ...ok, consecutive_failures: 3 }, limits: ok } }, env).status, 'critical')
  assert.deepEqual(Object.keys(health.expectedTasks({ STRIPE_MODE: 'live', PRINTINGBG_ENABLE_PAID_EMAIL: 'true' })), ['paid-email'])
})

// ---------- reconciliation with fake database + fake Stripe (MOCKS)
function schedulerWith({ rows = [], recovery = [], sync, stripeError, billingCalls }) {
  const log = { finish: [], release: [], recFinish: [], runs: [] }
  const rpc = (name, a) => {
    const r = data => Object.assign(Promise.resolve({ data, error: null }), { throwOnError: () => Promise.resolve({ data, error: null }) })
    if (name === 'billing_reconcile_claim') return r(rows)
    if (name === 'billing_recovery_claim') return r(recovery)
    if (name === 'billing_reconcile_finish') { log.finish.push(a); return r(true) }
    if (name === 'billing_reconcile_release') { log.release.push(a); return r(true) }
    if (name === 'billing_recovery_finish') { log.recFinish.push(a); return r(true) }
    if (name === 'billing_cron_record') { log.runs.push(a.p_phase); return r(null) }
    if (name === 'apply_billing_event') return r(null)
    throw new Error('unexpected rpc ' + name)
  }
  const admin = { rpc, from: () => ({ select: () => ({ eq: () => ({ single: () => Object.assign(Promise.resolve({ data: { id: 'c', kind: 'subscription', state: 'pending', session_id: 'cs_live_1', customer: 'cus_1', amount: 499 } }), { throwOnError: () => Promise.resolve({ data: { id: 'c', kind: 'subscription', state: 'pending', session_id: 'cs_live_1', customer: 'cus_1', amount: 499 } }) }) }) }) }) }
  const stripe = { checkout: { sessions: { retrieve: async () => { if (stripeError) throw stripeError; return { livemode: true, id: 'cs_live_1', metadata: { printingbg_ref: 'c' }, mode: 'subscription', customer: 'cus_1', status: 'complete', subscription: 'sub_1' } } } } }
  const mod = load('lib/billing/scheduler', {
    stripe: { __esModule: true, default: Stripe },
    '@supabase/supabase-js': {},
    '../stripe': { billingDb: async () => ({ admin }), billing: async () => { billingCalls.n++; return { admin, stripe, live: true, platform: 'acct_x' } } },
    './policy': { check: (v) => { if (!v) throw new Error('check'); }, objectId: v => (typeof v === 'string' ? v : v?.id ?? null) },
    './subscription-state': { BINDING_COLUMNS: '*', syncSubscription: sync },
    '../plans/notifications': { drainPlanNotifications: async () => ({}) }, '../cache-sync': { syncPublicListings() {} },
  }, { STRIPE_MODE: 'live' })
  return { mod, log }
}
const claimed = n => ({ checkout_id: 'c' + n, subscription: 'sub_' + n, status: 'active', lease: 'l' + n, failures: 0 })

test('reconcile: an empty queue exits at once without any Stripe request', async () => {
  const billingCalls = { n: 0 }
  const { mod, log } = schedulerWith({ billingCalls, sync: async () => { throw new Error('must not run') } })
  const r = await mod.runReconciliation()
  assert.equal(billingCalls.n, 0, 'billing() (two Stripe calls) is never created for an empty queue')
  assert.equal(r.claimed, 0)
  assert.deepEqual(log.runs, ['start', 'ok'])
})

test('reconcile: unchanged state is skipped (no event row), changed state is applied under a unique key, leases are always finished', async () => {
  const billingCalls = { n: 0 }
  const keys = []
  const sync = async (_ctx, b, sub, meta, opts) => { keys.push(meta.eventId); assert.equal(opts.skipIfUnchanged, true); return sub === 'sub_2' ? { duplicate: false, state: {} } : { skipped: true, state: {} } }
  const { mod, log } = schedulerWith({ rows: [claimed(1), claimed(2)], sync, billingCalls })
  const r = await mod.runReconciliation()
  assert.deepEqual([r.checked, r.changed, r.unchanged, r.failed], [2, 1, 1, 0])
  assert.equal(log.finish.length, 2); assert.ok(log.finish.every(f => f.p_ok === true))
  assert.equal(new Set(keys).size, 2); assert.ok(keys.every(k => /^reconcile:sub_\d:\d+$/.test(k)), 'one key per observation, never an hourly bucket')
})

test('reconcile: Stripe 429 stops the run, hands the rest back untouched and honours Retry-After; a single failure is isolated', async () => {
  const billingCalls = { n: 0 }
  let n = 0
  const limit = new Stripe.errors.StripeRateLimitError({ message: 'slow down', type: 'rate_limit_error', statusCode: 429, headers: { 'retry-after': '90' } })
  const sync = async () => { if (++n === 1) throw limit; return { skipped: true } }
  const { mod, log } = schedulerWith({ rows: [claimed(1), claimed(2), claimed(3)], sync, billingCalls })
  const r = await mod.runReconciliation()
  assert.equal(n, 1, 'no further Stripe call after the 429')
  assert.deepEqual([r.failed, r.released, r.throttled], [1, 2, true])
  assert.equal(log.finish[0].p_ok, false); assert.equal(log.finish[0].p_retry_after_seconds, 90)
  assert.equal(log.release.length, 2); assert.equal(log.finish.length, 1, 'released rows count no failure')

  const other = schedulerWith({ rows: [claimed(1), claimed(2)], billingCalls, sync: async (_c, _b, sub) => { if (sub === 'sub_1') throw new Error('boom'); return { skipped: true } } })
  const r2 = await other.mod.runReconciliation()
  assert.deepEqual([r2.failed, r2.unchanged, r2.released], [1, 1, 0], 'one bad subscription does not stop the others')
})

test('checkout recovery: a completed session is synced through the normal path; an expired one is closed; an open one waits; nothing is invented', async () => {
  const billingCalls = { n: 0 }
  const events = []
  const sync = async (_ctx, b, sub, meta) => { events.push([sub, meta.type]); return { duplicate: false, state: {} } }
  const { mod, log } = schedulerWith({ recovery: [{ id: 'c', session_id: 'cs_live_1', attempts: 1 }], billingCalls, sync })
  const r = await mod.runReconciliation()
  assert.equal(r.recovered, 1); assert.deepEqual(events, [['sub_1', 'checkout.session.completed']])
  assert.deepEqual(log.recFinish.map(f => f.p_done), [true])
  // a Stripe error leaves it for the next try (back-off in the database)
  const bad = schedulerWith({ recovery: [{ id: 'c', session_id: 'cs_live_1', attempts: 1 }], billingCalls, sync, stripeError: new Stripe.errors.StripeAPIError({ message: 'x', type: 'api_error', statusCode: 503 }) })
  await bad.mod.runReconciliation()
  assert.deepEqual(bad.log.recFinish.map(f => f.p_done), [false])
})
