// Mission 005G: unit checks that need no database — plan catalog, listing states, notification rendering and the delivery worker (fake db).
import assert from 'node:assert/strict'
import { PLAN_CATALOG, PAID_PLAN_IDS, COMMISSION, catalogPlan, isPaidPlanId, limitLabel, planPriceLabel } from '../src/lib/plans/catalog'
import { listingStatusKey, listingStatusBadges } from '../src/lib/listing-status'
import type { SupabaseClient } from '@supabase/supabase-js'
import { planMail, renderPlanNotification, drainPlanNotifications, runPlanTransitionCycle, type PlanNotificationKind } from '../src/lib/plans/notifications'

let n = 0
const t = async (name: string, fn: () => void | Promise<void>) => { await fn(); n++; console.log('PASS ', name) }

await t('catalog: exactly Free 3, Build 10, Build Pro 25, Business unlimited; monthly euro cents', () => {
  assert.deepEqual(PLAN_CATALOG.map(p => [p.id, p.name, p.priceCents, p.maxListings]),
    [['free', 'Free', 0, 3], ['build', 'Build', 499, 10], ['pro', 'Build Pro', 990, 25], ['business', 'Business', 2490, null]])
})
await t('catalog: no yearly price, no legacy plan, no invented limit for Business', () => {
  assert.equal(catalogPlan('starter'), undefined); assert.equal(catalogPlan('unlimited'), undefined)
  assert.equal(catalogPlan('business')!.maxListings, null)
  assert.ok(!('priceYearly' in PLAN_CATALOG[1]))
})
await t('catalog: commission is 10% card / 0% cash on delivery for every plan', () => assert.deepEqual(COMMISSION, { cardBps: 1000, cashOnDeliveryBps: 0 }))
await t('catalog: paid ids and labels', () => {
  assert.deepEqual(PAID_PLAN_IDS, ['build', 'pro', 'business']); assert.ok(isPaidPlanId('pro')); assert.ok(!isPaidPlanId('free')); assert.ok(!isPaidPlanId('starter'))
  assert.equal(limitLabel(null), 'Неограничен брой активни обяви'); assert.equal(limitLabel(10), 'До 10 активни обяви'); assert.match(planPriceLabel(catalogPlan('build')!), /^4,99/)
})
await t('catalog: Build Pro accepts both Stripe product names (before and after the Live rename)', () => {
  const names = catalogPlan('pro')!.stripeProductNames; assert.ok(names.includes('3DPrintingBG Pro') && names.includes('3DPrintingBG Build Pro'))
})

const L = (over: object) => ({ is_active: false, archived_at: null, hidden_reason: null as string | null, moderation_status: 'active' as string | null, ...over })
await t('state: hidden by plan limit is its own state', () => assert.equal(listingStatusKey(L({ hidden_reason: 'plan_limit' })), 'limit_hidden'))
await t('state: archived by the seller wins over a limit marker', () => assert.equal(listingStatusKey(L({ hidden_reason: 'plan_limit', archived_at: '2030-01-01' })), 'archived'))
await t('state: moderator return wins over a limit marker; archive + flag stays archived', () => {
  assert.equal(listingStatusKey(L({ hidden_reason: 'plan_limit', moderation_status: 'flagged' })), 'needs_edit')
  assert.equal(listingStatusKey(L({ moderation_status: 'flagged', archived_at: '2030-01-01' })), 'archived')
})
await t('state: an active listing is active; out of stock is not a state', () => {
  assert.equal(listingStatusKey(L({ is_active: true })), 'active')
  assert.ok(listingStatusBadges(L({ hidden_reason: 'plan_limit' })).length >= 1)
})

const kinds: PlanNotificationKind[] = ['grace_started', 'grace_15d', 'grace_7d', 'grace_24h', 'limit_applied', 'listings_hidden', 'upgrade_ok', 'subscription_expiring', 'payment_failed']
await t('notifications: all nine kinds render subject, title, body and a local link', () => {
  for (const k of kinds) { const m = renderPlanNotification(k, { ends_at: '2030-02-01T00:00:00Z', future_cap: 3, affected: 4, days_left: 7, plan_name: 'Build', max_listings: 10, until: '2030-03-01T00:00:00Z', hidden: 4 }); assert.ok(m.subject && m.title && m.body && m.href.startsWith('/'), k) }
})
await t('notifications: payload values are escaped in the e-mail', () => {
  const mail = planMail('a@b.bg', 'upgrade_ok', { plan_name: '<script>alert(1)</script>', max_listings: 10 })
  assert.ok(!mail.html.includes('<script>')); assert.ok(mail.html.includes('&lt;script&gt;'))
})

// A tiny fake of the database client: rpc/from are what the worker uses.
type Call = [string, Record<string, unknown>]
function fakeDb(jobs: object[], email: string | null, finishOk = true) {
  const calls: Call[] = []
  const thenable = (data: unknown) => ({ data, error: null, throwOnError() { return this }, then(res: (v: { data: unknown; error: null }) => unknown) { return Promise.resolve({ data, error: null }).then(res) } })
  return {
    calls,
    rpc(name: string, args: Record<string, unknown>) { calls.push([name, args]); if (name === 'claim_plan_notifications') return thenable(jobs); if (name === 'finish_plan_notification') return Promise.resolve({ data: finishOk, error: null }); return thenable(0) },
    from() { return { select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: email ? { email } : null }) }) }) } },
  } as unknown as SupabaseClient & { calls: Call[] }
}
const job = (over = {}) => ({ id: 'n1', shop_id: 's', user_id: 'u', kind: 'upgrade_ok', payload: { plan_name: 'Build', max_listings: 10 }, lease: 'l1', attempts: 1, ...over })
process.env.STRIPE_MODE = 'sandbox'

await t('worker: a Sandbox run needs a test transport; a Live-style run without the flag refuses', async () => {
  await assert.rejects(drainPlanNotifications(fakeDb([], 'a@b.bg')), /mode mismatch/)
  process.env.STRIPE_MODE = 'live'; delete process.env.PRINTINGBG_PLAN_NOTIFICATIONS
  await assert.rejects(drainPlanNotifications(fakeDb([], 'a@b.bg')), /mode mismatch/)
  await assert.rejects(drainPlanNotifications(fakeDb([], 'a@b.bg'), { transport: async () => {} }), /mode mismatch/)
  process.env.STRIPE_MODE = 'sandbox'
})
await t('worker: sends through the test transport with a stable idempotency key and records test_sent', async () => {
  const sent: [{ to: string }, string][] = []; const db = fakeDb([job()], 'a@b.bg')
  const r = await drainPlanNotifications(db, { transport: async (m, k) => { sent.push([m, k]) } })
  assert.equal(r.testSent, 1); assert.equal(sent[0][1], 'plan-notification/n1'); assert.equal(sent[0][0].to, 'a@b.bg')
  assert.equal(db.calls.at(-1)![1].p_result, 'test_sent')
})
await t('worker: a transport error is a retry, not a loss', async () => {
  const db = fakeDb([job()], 'a@b.bg'); const r = await drainPlanNotifications(db, { transport: async () => { throw new Error('451 temporary') } })
  assert.equal(r.retry, 1); assert.equal(db.calls.at(-1)![1].p_result, 'retry')
})
await t('worker: no e-mail address is skipped (the in-platform notification remains)', async () => {
  const db = fakeDb([job()], null); const r = await drainPlanNotifications(db, { transport: async () => { throw new Error('must not send') } })
  assert.equal(r.skipped, 1)
})
await t('worker: a lost lease is reported as unconfirmed', async () => {
  const r = await drainPlanNotifications(fakeDb([job()], 'a@b.bg', false), { transport: async () => {} }); assert.equal(r.unconfirmed, 1)
})
await t('cycle: in Live without the notification flag nothing is sent', async () => {
  process.env.STRIPE_MODE = 'live'; delete process.env.PRINTINGBG_PLAN_NOTIFICATIONS
  const db = fakeDb([job()], 'a@b.bg'); const r = await runPlanTransitionCycle(db)
  assert.equal(r.delivery, null); assert.ok(!db.calls.some((c: Call) => c[0] === 'claim_plan_notifications')); process.env.STRIPE_MODE = 'sandbox'
})
console.log(`\n${n} passed`)
