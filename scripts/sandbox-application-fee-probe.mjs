// T9 (005J Phase 2): real Stripe SANDBOX probe of application_fee behaviour on a direct charge and its refunds.
// Test mode only: refuses any key that is not sk_test_/rk_test_. Creates test PaymentIntents on a Sandbox connected account; prints only amounts.
import { readFileSync } from 'node:fs'
const R = new URL('../', import.meta.url).pathname.replace(/^\/(\w:)/, '$1')
const env = Object.fromEntries(readFileSync(R + '.env.development.local', 'utf8').split(/\r?\n/).filter(l => /^[A-Z_0-9]+=/.test(l)).map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^["']|["']$/g, '')]))
const KEY = env.PRINTINGBG_STRIPE_SANDBOX_KEY
if (!/^(sk|rk)_test_/.test(KEY ?? '')) throw new Error('Refusing: not a Stripe test-mode key')
const ACCT = process.argv[2]; if (!/^acct_/.test(ACCT ?? '')) throw new Error('usage: node sandbox-application-fee-probe.mjs acct_...')
const form = (o, p = '') => Object.entries(o).flatMap(([k, v]) => typeof v === 'object' ? form(v, p ? `${p}[${k}]` : k) : [`${encodeURIComponent(p ? `${p}[${k}]` : k)}=${encodeURIComponent(v)}`]).join('&')
const api = async (method, path, body, { account, idem } = {}) => {
  const r = await fetch('https://api.stripe.com/v1/' + path, { method, headers: { authorization: 'Bearer ' + KEY, 'content-type': 'application/x-www-form-urlencoded', ...(account ? { 'stripe-account': account } : {}), ...(idem ? { 'idempotency-key': idem } : {}) }, body: body ? form(body) : undefined })
  const j = await r.json(); if (!r.ok) return { error: j.error?.code ?? j.error?.message?.slice(0, 120), status: r.status }
  return j
}
const out = {}
const charge = async (amount, fee) => {
  const pi = await api('POST', 'payment_intents', { amount, currency: 'eur', application_fee_amount: fee, payment_method: 'pm_card_visa', confirm: true, automatic_payment_methods: { enabled: true, allow_redirects: 'never' } }, { account: ACCT })
  if (pi.error) throw new Error('charge failed: ' + pi.error)
  if (pi.status !== 'succeeded') throw new Error('payment intent status ' + pi.status + ' ' + (pi.last_payment_error?.code ?? ''))
  let ch = await api('GET', `charges/${pi.latest_charge}?expand[]=balance_transaction`, null, { account: ACCT })
  for (let i = 0; i < 5 && !ch.balance_transaction; i++) { await new Promise(r => setTimeout(r, 1500)); ch = await api('GET', `charges/${pi.latest_charge}?expand[]=balance_transaction`, null, { account: ACCT }) }
  return { pi, ch }
}
const feeState = async id => { const f = await api('GET', `application_fees/${id}`); return { amount: f.amount, refunded: f.amount_refunded, refunds: f.refunds?.data?.length } }
const stamp = Date.now()

// A: full refund, platform default (refund_application_fee not set)
{ const { ch } = await charge(1000, 100); const fee = ch.application_fee
  out.A_charge = { amount: ch.amount, application_fee_amount: ch.application_fee_amount, stripe_processing_fee_on_connected_acct: ch.balance_transaction.fee, net_to_connected: ch.balance_transaction.net }
  await api('POST', 'refunds', { charge: ch.id }, { account: ACCT, idem: 'a-' + stamp })
  out.A_full_refund_default = await feeState(fee) }
// B: full refund with refund_application_fee=true
{ const { ch } = await charge(1000, 100); const fee = ch.application_fee
  await api('POST', 'refunds', { charge: ch.id, refund_application_fee: true }, { account: ACCT, idem: 'b-' + stamp })
  out.B_full_refund_flag = await feeState(fee) }
// C: three partial refunds with refund_application_fee=true on an odd amount: how does Stripe split the fee? (1001 cents, fee 100)
{ const { ch } = await charge(1001, 100); const fee = ch.application_fee; const steps = []
  for (const [i, amt] of [333, 333, 335].entries()) { await api('POST', 'refunds', { charge: ch.id, amount: amt, refund_application_fee: true }, { account: ACCT, idem: `c${i}-${stamp}` }); steps.push((await feeState(fee)).refunded) }
  out.C_partial_flag_cumulative_fee_refunded = steps }
// D: partial refund WITHOUT the flag, then a separate application-fee refund; then an over-refund attempt and an idempotent repeat
{ const { ch } = await charge(1000, 100); const fee = ch.application_fee
  await api('POST', 'refunds', { charge: ch.id, amount: 400 }, { account: ACCT, idem: 'd1-' + stamp })
  out.D_after_partial_no_flag = await feeState(fee)
  const r1 = await api('POST', `application_fees/${fee}/refunds`, { amount: 40 }, { idem: 'd2-' + stamp })
  const r1b = await api('POST', `application_fees/${fee}/refunds`, { amount: 40 }, { idem: 'd2-' + stamp })
  out.D_separate_fee_refund = { created: r1.id ? 'ok' : r1.error, idempotent_repeat_same_id: r1.id === r1b.id, state: await feeState(fee) }
  const over = await api('POST', `application_fees/${fee}/refunds`, { amount: 100 }, { idem: 'd3-' + stamp })
  out.D_over_refund_attempt = over.error ? { rejected: over.error } : { accepted: true, state: await feeState(fee) } }
console.log(JSON.stringify(out, null, 1))
