// Stripe SANDBOX (test mode) subscription lifecycle with a test clock: no real money, everything is deleted at the end.
import { parseEnv } from 'node:util'; import { readFileSync } from 'node:fs'
const env = parseEnv(readFileSync('.env.development.local', 'utf8')); const key = env.PRINTINGBG_STRIPE_SANDBOX_KEY
if (!key || !key.startsWith('sk_test_') && !key.startsWith('rk_test_')) { console.error('not a test key'); process.exit(2) }
const enc = (o, p = '') => Object.entries(o).flatMap(([k, v]) => v && typeof v === 'object' ? enc(v, p ? `${p}[${k}]` : k) : [[p ? `${p}[${k}]` : k, String(v)]])
const call = async (path, body, method) => { const r = await fetch('https://api.stripe.com/v1/' + path, { method: method ?? (body ? 'POST' : 'GET'), headers: { Authorization: 'Bearer ' + key, ...(body ? { 'content-type': 'application/x-www-form-urlencoded' } : {}) }, body: body ? new URLSearchParams(enc(body)) : undefined }); const j = await r.json(); if (j.error) throw new Error(path + ': ' + j.error.message); return j }
const acct = await call('account'); if (acct.id !== env.PRINTINGBG_STRIPE_SANDBOX_ACCOUNT) { console.error('wrong account'); process.exit(2) }
const P = { build: env.PRINTINGBG_SANDBOX_BUILD_PRICE, pro: env.PRINTINGBG_SANDBOX_PRO_PRICE, business: env.PRINTINGBG_SANDBOX_BUSINESS_PRICE }
const out = []; const note = (k, v) => { out.push([k, v]); console.log(k.padEnd(52), JSON.stringify(v)) }
const wait = async clock => { for (let i = 0; i < 60; i++) { const c = await call('test_helpers/test_clocks/' + clock); if (c.status === 'ready') return c; await new Promise(r => setTimeout(r, 1500)) } throw new Error('clock timeout') }
let clock
try {
  const t0 = Math.floor(Date.now() / 1000)
  clock = (await call('test_helpers/test_clocks', { frozen_time: t0, name: 'printingbg-005g' })).id
  const cus = await call('customers', { test_clock: clock, name: 'Sandbox 005G lifecycle' })
  const good = await call('payment_methods', { type: 'card', card: { token: 'tok_visa' } }); await call(`payment_methods/${good.id}/attach`, { customer: cus.id })
  await call('customers/' + cus.id, { invoice_settings: { default_payment_method: good.id } })
  const sub = await call('subscriptions', { customer: cus.id, items: [{ price: P.build }], metadata: { printingbg_ref: 'sandbox-005g' }, expand: ['latest_invoice'] })
  note('1 initial Build: status / invoice paid / amount', [sub.status, sub.latest_invoice.status, sub.latest_invoice.amount_paid])
  const itemId = sub.items.data[0].id
  // upgrade Build -> Build Pro with proration (preview first, then apply)
  const preview = await call('invoices/create_preview', { customer: cus.id, subscription: sub.id, subscription_details: { items: [{ id: itemId, price: P.pro }], proration_behavior: 'create_prorations' } })
  note('2 upgrade preview Build->Build Pro (cents, total)', preview.total)
  const up = await call('subscriptions/' + sub.id, { items: [{ id: itemId, price: P.pro }], proration_behavior: 'always_invoice', expand: ['latest_invoice'] })
  note('2 upgrade applied: status / price / invoice status / amount', [up.status, up.items.data[0].price.id === P.pro, up.latest_invoice.status, up.latest_invoice.amount_paid])
  // downgrade Build Pro -> Build at the next renewal: schedule the change, no refund
  const down = await call('subscriptions/' + sub.id, { items: [{ id: itemId, price: P.build }], proration_behavior: 'none' })
  note('3 downgrade (no proration): price is Build now, same period end', [down.items.data[0].price.id === P.build, down.items.data[0].current_period_end === up.items.data[0].current_period_end])
  // renewal one month later
  await call('test_helpers/test_clocks/' + clock + '/advance', { frozen_time: t0 + 32 * 86400 }); await wait(clock)
  const renewed = await call('subscriptions/' + sub.id + '?expand[]=latest_invoice')
  note('4 renewal after 32 days: status / invoice / amount', [renewed.status, renewed.latest_invoice.status, renewed.latest_invoice.amount_paid])
  // failed payment: replace the card with one that always declines
  const bad = await call('payment_methods', { type: 'card', card: { token: 'tok_chargeCustomerFail' } }).catch(() => null)
  if (bad) { await call(`payment_methods/${bad.id}/attach`, { customer: cus.id }).catch(e => note('5 attach of the declining card', e.message)); await call('customers/' + cus.id, { invoice_settings: { default_payment_method: bad.id } }).catch(() => {}) }
  await call('test_helpers/test_clocks/' + clock + '/advance', { frozen_time: t0 + 64 * 86400 }); await wait(clock)
  const failed = await call('subscriptions/' + sub.id + '?expand[]=latest_invoice')
  note('5 failed renewal: subscription status / invoice status', [failed.status, failed.latest_invoice.status])
  // recovery: good card again, pay the open invoice
  await call('customers/' + cus.id, { invoice_settings: { default_payment_method: good.id } })
  if (failed.latest_invoice.status === 'open') { const paid = await call('invoices/' + failed.latest_invoice.id + '/pay', { payment_method: good.id }); note('6 recovery: invoice paid', paid.status) }
  const rec = await call('subscriptions/' + sub.id); note('6 recovery: subscription status', rec.status)
  // cancel at period end, then expiry
  const cap = await call('subscriptions/' + sub.id, { cancel_at_period_end: 'true' }); note('7 cancel at period end flag / still active', [cap.cancel_at_period_end, cap.status])
  await call('test_helpers/test_clocks/' + clock + '/advance', { frozen_time: t0 + 100 * 86400 }); await wait(clock)
  const ended = await call('subscriptions/' + sub.id); note('8 after the period end: status', ended.status)
} catch (e) { console.error('ERROR', e.message) } finally {
  if (clock) { await call('test_helpers/test_clocks/' + clock, undefined, 'DELETE').then(() => console.log('cleanup: test clock, customer and subscriptions deleted')).catch(e => console.error('cleanup failed', e.message)) }
}
