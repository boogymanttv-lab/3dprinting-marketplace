import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

// Mission 005G: the subscription Checkout route follows the single plan catalog (Free 3 / Build 10 / Build Pro 25 / Business unlimited).
function load(file, modules = {}, env = {}) {
  const code = ts.transpileModule(readFileSync(new URL('../src/' + file + '.ts', import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  const exports = {}
  runInNewContext(code, { exports, Buffer, process: { env }, require: name => { assert.ok(name in modules, name); return modules[name] } }, { filename: file })
  return exports
}
const catalog = load('lib/plans/catalog')
const policy = load('lib/billing/policy', { './sandbox-db': load('lib/billing/sandbox-db', {}, {}) })
const env = { STRIPE_MODE: 'sandbox', PRINTINGBG_SANDBOX_BUILD_PRICE: 'price_build', PRINTINGBG_SANDBOX_PRO_PRICE: 'price_pro', PRINTINGBG_SANDBOX_BUSINESS_PRICE: 'price_business' }

function route(overrides = {}) {
  const created = []
  const chain = data => { const q = new Proxy({}, { get: (_, k) => k === 'throwOnError' ? () => ({ data }) : k === 'then' ? undefined : () => q }); return q }
  const tables = { shops: { id: 'shop', owner_id: 'u', is_active: true }, billing_checkouts: null }
  const prices = { price_build: [499, '3DPrintingBG Build'], price_pro: [990, '3DPrintingBG Build Pro'], price_business: [2490, '3DPrintingBG Business'], ...overrides.prices }
  const context = {
    user: { id: 'u' }, live: false,
    admin: { from: t => chain(tables[t]) },
    stripe: {
      prices: { retrieve: async id => ({ id, livemode: false, active: true, currency: 'eur', unit_amount: prices[id][0], billing_scheme: 'per_unit',
        recurring: { interval: 'month', interval_count: 1, usage_type: 'licensed' }, product: { name: prices[id][1], active: true, livemode: false, deleted: false } }) },
      customers: { create: async () => ({ id: 'cus', livemode: false, metadata: { printingbg_user: 'u' } }), retrieve: async () => ({ id: 'cus', livemode: false, metadata: { printingbg_user: 'u' } }) },
      subscriptions: { list: async () => ({ has_more: false, data: [] }) },
    },
  }
  const api = load('app/api/stripe/checkout/route', {
    '@/lib/stripe': { authenticated: async () => context, billingResponse: f => f() },
    '@/lib/billing/checkout': { checkout: async (_ctx, draft) => { created.push(draft); return { url: 'hosted' } } },
    '@/lib/billing/policy': policy, '@/lib/plans/catalog': catalog,
  }, env)
  return { post: body => api.POST({ json: async () => body }), created }
}
const body = (planId, extra = {}) => ({ planId, interval: 'monthly', shopId: 'shop', ...extra })

test('the catalog is the single definition: Free 3, Build 10, Build Pro 25, Business unlimited, 10% card / 0% cash', () => {
  assert.equal(JSON.stringify(catalog.PLAN_CATALOG.map(p => [p.id, p.priceCents, p.maxListings])), JSON.stringify([['free', 0, 3], ['build', 499, 10], ['pro', 990, 25], ['business', 2490, null]]))
  assert.equal(catalog.COMMISSION.cardBps, 1000); assert.equal(catalog.COMMISSION.cashOnDeliveryBps, 0)
})

test('Checkout accepts Build, Build Pro and Business at the catalog price, monthly only', async () => {
  for (const [id, amount] of [['build', 499], ['pro', 990], ['business', 2490]]) {
    const { post, created } = route()
    assert.equal((await post(body(id))).url, 'hosted')
    assert.equal(created[0].plan_id, id); assert.equal(created[0].amount, amount); assert.equal(created[0].price_id, 'price_' + id)
  }
})

test('Checkout refuses retired and unknown plans, yearly billing and the free plan', async () => {
  for (const planId of ['starter', 'unlimited', 'free', 'enterprise', undefined]) await assert.rejects(route().post(body(planId)))
  await assert.rejects(route().post({ ...body('build'), interval: 'yearly' }))
})

test('Build Pro keeps its Stripe product through the rename: both names are accepted, others are not', async () => {
  for (const name of ['3DPrintingBG Pro', '3DPrintingBG Build Pro']) assert.equal((await route({ prices: { price_pro: [990, name] } }).post(body('pro'))).url, 'hosted')
  await assert.rejects(route({ prices: { price_pro: [990, '3DPrintingBG Business'] } }).post(body('pro')))
})

test('Checkout refuses a Stripe price whose amount differs from the catalog', async () => {
  await assert.rejects(route({ prices: { price_build: [599, '3DPrintingBG Build'] } }).post(body('build')))
  await assert.rejects(route({ prices: { price_pro: [1990, '3DPrintingBG Pro'] } }).post(body('pro')))
})

test('SQL post-check, checkout constraint and the TypeScript catalog state the same four offers', () => {
  const sql = readFileSync(new URL('../supabase/production/005g-01-plan-catalog.sql', import.meta.url), 'utf8')
  for (const p of catalog.PLAN_CATALOG) {
    const limit = p.maxListings === null ? 'max_listings is null' : `max_listings=${p.maxListings}`
    assert.ok(sql.includes(`id='${p.id}' and amount=${p.priceCents} and ${limit}`), `SQL post-check states ${p.id}`)
  }
  assert.ok(sql.includes("array['build','pro','business']"), 'checkout plan constraint lists the three paid plans')
  const state = readFileSync(new URL('../supabase/production/005g-02-listing-states-and-limits.sql', import.meta.url), 'utf8')
  assert.ok(state.includes('started_at timestamptz') && !/started_at timestamptz[^,\n]*default now\(\)/.test(state), 'the grace period has no start by default')
})

test('no yearly toggle, retired plan names or unsupported feature promises remain in the plans UI', () => {
  const ui = readFileSync(new URL('../src/components/plans/PlansGrid.tsx', import.meta.url), 'utf8') + readFileSync(new URL('../src/app/plans/page.tsx', import.meta.url), 'utf8')
  assert.doesNotMatch(ui, /yearly|Годишно|BillingInterval/)
  assert.doesNotMatch(ui, /API достъп|масово качване|промо банер|топ позиции|API access/i)
  assert.match(ui, /Предстои/)
})
