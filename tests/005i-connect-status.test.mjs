import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

// Mission 005I-D: the seller's card-payment (Connect) state. Pure logic, no network, no Stripe (MOCK account objects).
function load(file, modules = {}) {
  const code = ts.transpileModule(readFileSync(new URL('../src/' + file + '.ts', import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  const exports = {}
  runInNewContext(code, { exports, Buffer, URL, console, process: { env: {} }, require: name => { assert.ok(name in modules, 'unexpected import ' + name); return modules[name] } }, { filename: file })
  return exports
}
const policy = load('lib/billing/policy', { './sandbox-db': { PRODUCTION_SUPABASE_REF: 'x', sandboxDatabase() {}, validHostedKeys() {} } })
const connect = load('lib/billing/connect', { './policy': policy, '../cache-sync': { syncPublicListings() {} } })
const status = load('lib/billing/connect-status', { './policy': policy, './connect': connect })

const SHOP = '11111111-2222-3333-4444-555555555555'
const OTHER = '99999999-2222-3333-4444-555555555555'
const live = (extra = {}) => ({ STRIPE_MODE: 'live', ...extra })

test('feature disabled / pilot restricted / open are decided before any Stripe request', () => {
  assert.equal(status.connectAvailability(live(), SHOP), 'disabled')
  assert.equal(status.connectAvailability(live({ PRINTINGBG_ENABLE_LIVE_CONNECT: 'false', PRINTINGBG_LIVE_PILOT_SHOPS: SHOP }), SHOP), 'disabled')
  assert.equal(status.connectAvailability(live({ PRINTINGBG_ENABLE_LIVE_CONNECT: 'true' }), SHOP), 'pilot_restricted')
  assert.equal(status.connectAvailability(live({ PRINTINGBG_ENABLE_LIVE_CONNECT: 'true', PRINTINGBG_LIVE_PILOT_SHOPS: OTHER }), SHOP), 'pilot_restricted')
  assert.equal(status.connectAvailability(live({ PRINTINGBG_ENABLE_LIVE_CONNECT: 'true', PRINTINGBG_LIVE_PILOT_SHOPS: ' ' + SHOP }), SHOP), 'open')
  assert.equal(status.connectAvailability({ STRIPE_MODE: 'sandbox' }, SHOP), 'open', 'the isolated Sandbox is not gated')
})

test('a refused action explains itself instead of "Невалидни платежни данни"', () => {
  assert.throws(() => status.assertConnectOpen(live(), SHOP), e => e.status === 403 && e.message === 'Картовите плащания предстоят.')
  assert.throws(() => status.assertConnectOpen(live({ PRINTINGBG_ENABLE_LIVE_CONNECT: 'true' }), SHOP), e => e.status === 403 && /поетапно/.test(e.message) && !/Невалидни/.test(e.message))
  assert.doesNotThrow(() => status.assertConnectOpen(live({ PRINTINGBG_ENABLE_LIVE_CONNECT: 'true', PRINTINGBG_LIVE_PILOT_SHOPS: SHOP }), SHOP))
  for (const state of ['disabled', 'pilot_restricted']) assert.equal(status.canStartOnboarding(state), false, state + ': no onboarding button')
})

const account = (over = {}) => ({
  livemode: true, closed: false, dashboard: 'full', identity: { country: 'BG' },
  defaults: { responsibilities: { fees_collector: 'stripe', losses_collector: 'stripe', requirements_collector: 'stripe' } },
  configuration: { merchant: { applied: true, capabilities: { card_payments: { status: 'active' }, stripe_balance: { payouts: { status: 'active' } } } } },
  requirements: { summary: {}, entries: [] }, ...over,
})
const merchant = (card, payouts = 'active') => ({ applied: true, capabilities: { card_payments: { status: card }, stripe_balance: { payouts: { status: payouts } } } })

test('real Stripe account state maps to the seller states', () => {
  assert.equal(status.accountState(account(), true), 'enabled')
  assert.equal(status.accountState(account({ closed: true }), true), 'closed', 'a closed Stripe account is reported as closed (U5)')
  assert.equal(status.accountState(account({ livemode: false }), true), 'config_error', 'a Sandbox account is never shown as Live')
  assert.equal(status.accountState(account({ dashboard: 'express' }), true), 'config_error')
  const due = (deadline, errors = []) => ({ summary: { minimum_deadline: { status: deadline } }, entries: [{ minimum_deadline: { status: deadline }, errors }] })
  assert.equal(status.accountState(account({ configuration: { merchant: merchant('pending', 'inactive') }, requirements: due('currently_due') }), true), 'onboarding_incomplete')
  assert.equal(status.accountState(account({ configuration: { merchant: merchant('restricted', 'inactive') }, requirements: due('past_due') }), true), 'info_required')
  assert.equal(status.accountState(account({ configuration: { merchant: merchant('pending', 'inactive') }, requirements: { summary: {}, entries: [{ minimum_deadline: { status: 'eventually_due' }, errors: [{ code: 'verification_document_invalid' }] }] } }), true), 'info_required', 'a rejected document needs the seller')
  assert.equal(status.accountState(account({ configuration: { merchant: merchant('pending', 'inactive') }, requirements: { summary: {}, entries: [] } }), true), 'verification_pending')
  assert.equal(status.canStartOnboarding('verification_pending'), false, 'nothing for the seller to do while Stripe verifies')
  assert.equal(status.canStartOnboarding('enabled'), false)
  for (const state of ['not_connected', 'onboarding_incomplete', 'info_required']) assert.equal(status.canStartOnboarding(state), true)
  for (const state of Object.keys(status.connectMessages)) assert.ok(status.connectMessages[state].length > 10, state + ' has a message')
})

test('the panel no longer shows an always-active connect button', () => {
  const page = readFileSync(new URL('../src/app/dashboard/settings/page.tsx', import.meta.url), 'utf8')
  assert.match(page, /\/api\/stripe\/connect\/status/)
  assert.match(page, /connect\.canStart &&/)
  assert.doesNotMatch(page, /!\(connect\.chargesEnabled/)
  const onboard = readFileSync(new URL('../src/app/api/stripe/connect/onboard/route.ts', import.meta.url), 'utf8')
  assert.match(onboard, /assertConnectOpen/)
  assert.doesNotMatch(onboard, /check\(livePilotAllows/)
})
