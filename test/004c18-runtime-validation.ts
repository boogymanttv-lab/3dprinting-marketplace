/**
 * Mission 004C.18 — real API validation of the restricted Sandbox runtime key (rk_test_).
 * Run: npx tsx test/004c18-runtime-validation.ts [resultsJsonPath]
 * The key is read from a local env file and is never printed; all output is sanitized.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import Stripe from 'stripe'
import { connectApi, createSeller, createOnboardingLink } from '../src/lib/billing/connect'
import { checkoutParams } from '../src/lib/billing/checkout'

const SANDBOX = 'acct_1UhCsLPRwYpkvvAO'
const PRO_PRICE = 'price_1UmK2vPRwYpkvvAOltWSJF4a'
const SUB_FIXTURE = 'sub_1UmOGcPRwYpkvvAOR8lhdTZg'
const BASE = 'http://127.0.0.1:3300'
const file = process.env.PRINTINGBG_SANDBOX_RUNTIME_ENV ?? join(homedir(), '.3dprintingbg-sandbox-runtime.env')
const key = parseEnv(readFileSync(file, 'utf8')).PRINTINGBG_STRIPE_SANDBOX_RUNTIME_KEY ?? ''
if (!/^rk_test_[A-Za-z0-9]+$/.test(key)) { console.error('Runtime key missing or not rk_test_'); process.exit(2) }
const stripe = new Stripe(key, { maxNetworkRetries: 1 })

type Row = { id: string; name: string; permission: string; kind: 'read' | 'write' | 'negative'; result: 'PASS' | 'FAIL' | 'SKIP'; detail: string }
const rows: Row[] = []
const clean = (s: unknown) => String(s ?? '').replaceAll(key, '***').replace(/rk_(test|live)_[A-Za-z0-9*]+/g, 'rk_***').slice(0, 300)
type StripeErr = { statusCode?: number; code?: string; type?: string; message?: string }
const reason = (e: StripeErr) => `${e?.statusCode ?? ''} ${e?.code ?? e?.type ?? ''}: ${clean(e?.message)}`.trim()

async function guard() {
  const account = await stripe.accounts.retrieveCurrent()
  const balance = await stripe.balance.retrieve()
  if (account.id !== SANDBOX || balance.livemode !== false) throw new Error('GUARD: wrong account or livemode — aborting')
}

async function run<T>(id: string, name: string, permission: string, kind: Row['kind'], fn: () => Promise<{ value?: T; detail: string }>) {
  try {
    if (kind === 'write') await guard()
    const out = await fn()
    rows.push({ id, name, permission, kind, result: kind === 'negative' ? 'FAIL' : 'PASS', detail: kind === 'negative' ? 'Unexpectedly allowed: ' + out.detail : out.detail })
    return out.value
  } catch (err) {
    const e = err as StripeErr
    if (String(e?.message).startsWith('GUARD')) { console.error(e.message); writeOut(); process.exit(3) }
    rows.push({ id, name, permission, kind, result: kind === 'negative' ? 'PASS' : 'FAIL', detail: (kind === 'negative' ? 'Denied as expected: ' : '') + reason(e) })
    return undefined
  }
}

function writeOut() {
  const out = process.argv[2]
  if (out) writeFileSync(out, JSON.stringify(rows, null, 2))
}

async function extra() {
  await run('X0', 'GET /v1/account identity', 'none documented', 'read', async () => {
    if ((await stripe.accounts.retrieveCurrent()).id !== SANDBOX) throw new Error('GUARD: unexpected account')
    return { detail: 'Sandbox account confirmed' }
  })
  await run('X1', 'GET /v1/disputes (platform list + retrieve)', 'dispute_read in your account', 'read', async () => {
    const l = await stripe.disputes.list({ limit: 3 })
    if (l.data[0]) await stripe.disputes.retrieve(l.data[0].id)
    return { detail: `${l.data.length} disputes` }
  })
  await run('X2', 'GET /v1/charges list+retrieve (expand balance_transaction) and /v1/payment_intents/{id} on the platform', 'charge_read + payment_intent_read in your account', 'read', async () => {
    const l = await stripe.charges.list({ limit: 1 })
    if (!l.data[0]) return { detail: 'no platform charges' }
    const c = await stripe.charges.retrieve(l.data[0].id, { expand: ['balance_transaction'] })
    const pi = c.payment_intent ? await stripe.paymentIntents.retrieve(typeof c.payment_intent === 'string' ? c.payment_intent : c.payment_intent.id) : null
    return { detail: `charge ok, pi=${pi?.status ?? 'none'}` }
  })
  await run('X3', 'GET /v1/checkout/sessions/{id} expand payment_intent (platform, existing session)', 'checkout_session_read in your account', 'read', async () => {
    const l = await stripe.checkout.sessions.list({ limit: 1, status: 'complete' })
    if (!l.data[0]) return { detail: 'no completed sessions' }
    return { detail: 'status=' + (await stripe.checkout.sessions.retrieve(l.data[0].id, { expand: ['payment_intent'] })).status }
  })
  writeOut()
  for (const r of rows) console.log(`${r.result.padEnd(4)} ${r.id.padEnd(4)} ${r.name} | ${r.permission} | ${r.detail}`)
  process.exit(rows.some(r => r.result === 'FAIL') ? 1 : 0)
}

async function main() {
  if (process.argv[3] === 'extra') return extra()
  // Identity (read) — also decides whether anything else may run.
  const account = await run('A1', 'GET /v1/account (accounts.retrieveCurrent)', 'none documented', 'read', async () => {
    const a = await stripe.accounts.retrieveCurrent()
    if (a.id !== SANDBOX) throw new Error('GUARD: unexpected account')
    return { value: a, detail: 'account id matches the Sandbox platform' }
  })
  await run('A2', 'GET /v1/balance (platform)', 'balance_read', 'read', async () => {
    const b = await stripe.balance.retrieve()
    if (b.livemode !== false) throw new Error('GUARD: livemode')
    return { detail: 'livemode=false' }
  })
  if (!account) { console.error('Cannot continue: identity failed'); writeOut(); process.exit(3) }

  // Accounts v2 + Account Links (writes use the project code paths)
  const shop = randomUUID()
  const seller = await run<string>('B1', 'POST /v2/core/accounts (createSeller)', 'v2_account_storer_write', 'write', async () => {
    const id = await createSeller(stripe, shop, `printingbg-004c18-${shop.slice(0, 8)}@example.com`, false)
    return { value: id, detail: 'created Account v2, livemode=false' }
  })
  if (seller) {
    await run('B2', 'GET /v2/core/accounts/{id} (include configuration.merchant, defaults, requirements, identity)', 'v2_account_read', 'read', async () => {
      const a = await stripe.v2.core.accounts.retrieve(seller, { include: ['configuration.merchant', 'defaults', 'requirements', 'identity'] }, connectApi)
      if (a.livemode !== false || a.metadata?.printingbg_shop !== shop) throw new Error('metadata/livemode mismatch')
      return { detail: 'merchant applied=' + a.configuration?.merchant?.applied }
    })
    await run('B3', 'POST /v2/core/account_links (createOnboardingLink)', 'v2_account_storer_write', 'write', async () => {
      const url = await createOnboardingLink(stripe, seller, BASE, false)
      return { detail: 'Account Link host ok: ' + new URL(url).host }
    })
  } else {
    rows.push({ id: 'B2', name: 'v2 account retrieve', permission: 'v2_account_read', kind: 'read', result: 'SKIP', detail: 'no account created' })
    rows.push({ id: 'B3', name: 'Account Link', permission: 'v2_account_storer_write', kind: 'write', result: 'SKIP', detail: 'no account created' })
  }
  const listed = await run<Stripe.V2.Core.Account[]>('B4', 'GET /v2/core/accounts (list)', 'v2_account_read', 'read', async () => {
    const page = await stripe.v2.core.accounts.list({ limit: 10 }, connectApi)
    return { value: page.data, detail: `${page.data.length} accounts` }
  })

  // Customers, prices, subscriptions
  const customer = await run<string>('C1', 'POST /v1/customers', 'customer_write', 'write', async () => {
    const c = await stripe.customers.create({ metadata: { printingbg_user: randomUUID(), printingbg_mission: '004c18' } }, { idempotencyKey: 'c18-' + randomUUID() })
    return { value: c.id, detail: 'created, livemode=' + c.livemode }
  })
  if (customer) await run('C2', 'GET /v1/customers/{id}', 'customer_read (implied by customer_write)', 'read', async () => ({ detail: 'deleted=' + Boolean((await stripe.customers.retrieve(customer)).deleted) }))
  await run('C3', 'GET /v1/prices/{id} expand product', 'plan_read + product_read', 'read', async () => {
    const p = await stripe.prices.retrieve(PRO_PRICE, { expand: ['product'] })
    return { detail: `amount=${p.unit_amount}, product expanded=${typeof p.product === 'object'}` }
  })
  await run('C4', 'GET /v1/subscriptions list (status=all)', 'subscription_read', 'read', async () => ({ detail: `${(await stripe.subscriptions.list({ customer: customer ?? undefined, status: 'all', limit: 100 })).data.length} for new customer` }))
  await run('C5', 'GET /v1/subscriptions/{id} expand latest_invoice', 'subscription_read + invoice_read', 'read', async () => {
    const s = await stripe.subscriptions.retrieve(SUB_FIXTURE, { expand: ['latest_invoice'] })
    return { detail: 'status=' + s.status + ', invoice expanded=' + (typeof s.latest_invoice === 'object') }
  })
  await run('C6', 'GET /v1/invoices/{id} + /v1/invoice_payments', 'invoice_read', 'read', async () => {
    const s = await stripe.subscriptions.retrieve(SUB_FIXTURE)
    const invoiceId = typeof s.latest_invoice === 'string' ? s.latest_invoice : s.latest_invoice!.id
    const inv = await stripe.invoices.retrieve(invoiceId)
    const pays = await stripe.invoicePayments.list({ invoice: inv.id, limit: 2 })
    return { detail: `invoice status=${inv.status}, payments=${pays.data.length}` }
  })

  // Checkout on the platform (subscription + inline price_data credits)
  if (customer) {
    const sub = await run<string>('D1', 'POST /v1/checkout/sessions (subscription, existing Pro price)', 'checkout_session_write', 'write', async () => {
      const id = randomUUID()
      const s = await stripe.checkout.sessions.create(checkoutParams({ kind: 'subscription', shop_id: null, payload: {}, amount: 990, customer, price_id: PRO_PRICE, plan_id: 'pro' }, id, BASE), { idempotencyKey: 'c18-sub-' + id })
      if (!s.url || s.livemode !== false || !s.id.startsWith('cs_test_')) throw new Error('unexpected session')
      return { value: s.id, detail: `open session, total=${s.amount_total}` }
    })
    if (sub) {
      await run('D2', 'GET /v1/checkout/sessions/{id}', 'checkout_session_read (implied by write)', 'read', async () => ({ detail: 'status=' + (await stripe.checkout.sessions.retrieve(sub, { expand: ['payment_intent'] })).status }))
      await run('D3', 'POST /v1/checkout/sessions/{id}/expire', 'checkout_session_write', 'write', async () => ({ detail: 'status=' + (await stripe.checkout.sessions.expire(sub)).status }))
    }
    const credits = await run<string>('D4', 'POST /v1/checkout/sessions (credits, inline price_data/product_data, platform)', 'checkout_session_write only', 'write', async () => {
      const id = randomUUID()
      const s = await stripe.checkout.sessions.create(checkoutParams({ kind: 'credits_topup', shop_id: null, payload: { credits: 50 }, amount: 500, attempt: id }, id, BASE), { idempotencyKey: 'c18-credits-' + id })
      if (s.amount_total !== 500) throw new Error('amount mismatch')
      return { value: s.id, detail: 'inline price_data/product_data accepted without product/price write' }
    })
    if (credits) await run('D5', 'POST expire (credits session)', 'checkout_session_write', 'write', async () => ({ detail: 'status=' + (await stripe.checkout.sessions.expire(credits)).status }))
  }

  // Direct Charge on a connected account (Stripe-Account header + application_fee_amount, inline price_data)
  let direct: string | undefined
  const candidates = [...(listed ?? [])].filter(a => a.applied_configurations?.includes('merchant') && a.id !== seller && !a.closed).map(a => a.id)
  for (const acct of candidates) {
    let ok = false
    await run('E1:' + acct.slice(-4), 'POST /v1/checkout/sessions (Direct Charge, inline price_data, application_fee_amount) with Stripe-Account', 'checkout_session_write in connected accounts', 'write', async () => {
      const id = randomUUID()
      const s = await stripe.checkout.sessions.create(
        checkoutParams({ kind: 'order_payment', shop_id: null, payload: { unit: 2500, quantity: 1, title: 'Runtime validation item', listing_id: id }, amount: 2500, fee: 250, account_id: acct, attempt: id }, id, BASE),
        { stripeAccount: acct, idempotencyKey: 'c18-direct-' + id })
      if (!s.url || s.livemode !== false || s.amount_total !== 2500) throw new Error('unexpected session')
      ok = true
      return { value: s.id, detail: 'open Direct Charge session on connected account' }
    })
    if (ok) {
      direct = acct
      break
    }
  }
  if (!direct) rows.push({ id: 'E1', name: 'Direct Charge session', permission: 'checkout_session_write in connected accounts', kind: 'write', result: 'SKIP', detail: 'no connected account accepted the session (see failures above; may be capability, not permission)' })

  // Portal
  const portals = await run<string>('F1', 'GET /v1/billing_portal/configurations (list)', 'customer_portal_read', 'read', async () => {
    const l = await stripe.billingPortal.configurations.list({ limit: 5 })
    const c = l.data.find(x => x.is_default) ?? l.data[0]
    const full = await stripe.billingPortal.configurations.retrieve(c.id)
    return { value: c.id, detail: `cancel=${full.features.subscription_cancel.enabled}/${full.features.subscription_cancel.mode}, update=${full.features.subscription_update.enabled}` }
  })
  if (portals && customer) await run('F2', 'POST /v1/billing_portal/sessions', 'customer_portal_write', 'write', async () => {
    const s = await stripe.billingPortal.sessions.create({ customer, configuration: portals, return_url: BASE + '/dashboard/settings' })
    return { detail: 'portal session url host: ' + new URL(s.url).host }
  })

  // Financial reads
  await run('G1', 'GET /v1/application_fees (list + retrieve)', 'application_fee_read', 'read', async () => {
    const l = await stripe.applicationFees.list({ limit: 3 })
    if (l.data[0]) await stripe.applicationFees.retrieve(l.data[0].id)
    return { detail: `${l.data.length} fees` }
  })
  await run('G2', 'GET /v1/refunds (platform list)', 'charge_read', 'read', async () => ({ detail: `${(await stripe.refunds.list({ limit: 3 })).data.length} refunds` }))
  await run('G3', 'GET /v1/disputes (platform list)', 'dispute_read', 'read', async () => ({ detail: `${(await stripe.disputes.list({ limit: 3 })).data.length} disputes` }))
  if (direct) {
    const opts = { stripeAccount: direct }
    await run('G4', 'GET /v1/balance with Stripe-Account', 'balance_read in connected accounts', 'read', async () => ({ detail: 'livemode=' + (await stripe.balance.retrieve({}, opts)).livemode }))
    await run('G5', 'GET /v1/charges list+retrieve (expand balance_transaction) and /v1/payment_intents/{id} with Stripe-Account', 'charge_read + payment_intent_read in connected accounts', 'read', async () => {
      const l = await stripe.charges.list({ limit: 1 }, opts)
      if (!l.data[0]) return { detail: 'no charges on this connected account (not testable)' }
      const c = await stripe.charges.retrieve(l.data[0].id, { expand: ['balance_transaction'] }, opts)
      const pi = c.payment_intent ? await stripe.paymentIntents.retrieve(typeof c.payment_intent === 'string' ? c.payment_intent : c.payment_intent.id, {}, opts) : null
      return { detail: `charge ok, balance_transaction expanded=${typeof c.balance_transaction === 'object'}, pi=${pi?.status ?? 'none'}` }
    })
    await run('G6', 'GET /v1/disputes + /v1/refunds with Stripe-Account', 'dispute_read + charge_read in connected accounts', 'read', async () => {
      const d = await stripe.disputes.list({ limit: 2 }, opts)
      const r = await stripe.refunds.list({ limit: 2 }, opts)
      return { detail: `${d.data.length} disputes, ${r.data.length} refunds` }
    })
  }

  // Thin events
  await run('H1', 'GET /v2/core/events (list) + retrieve', 'event_read', 'read', async () => {
    const page = await stripe.v2.core.events.list({ limit: 5 }, connectApi)
    if (!page.data[0]) return { detail: 'no events yet' }
    const ev = await stripe.v2.core.events.retrieve(page.data[0].id, {}, connectApi)
    return { detail: `${page.data.length} events listed, retrieved type=${ev.type}, livemode=${ev.livemode}` }
  })

  // Negative controls: the key must stay restricted.
  await run('N1', 'POST /v1/products (must be denied)', 'product_write = None', 'negative', async () => ({ detail: 'product created ' + (await stripe.products.create({ name: 'c18-negative' })).id }))
  await run('N2', 'GET /v1/webhook_endpoints (must be denied)', 'webhook_read = None', 'negative', async () => ({ detail: `${(await stripe.webhookEndpoints.list({ limit: 1 })).data.length} endpoints` }))
  await run('N3', 'GET /v1/customers/{existing}/payment_methods is not needed; POST /v1/transfers (must be denied)', 'transfer_write = None', 'negative', async () => ({ detail: 'transfer created ' + (await stripe.transfers.create({ amount: 1, currency: 'eur', destination: direct ?? seller ?? SANDBOX })).id }))

  writeOut()
  for (const r of rows) console.log(`${r.result.padEnd(4)} ${r.id.padEnd(8)} ${r.name} | ${r.permission} | ${r.detail}`)
  const failed = rows.filter(r => r.result === 'FAIL').length
  console.log(`\nPASS ${rows.filter(r => r.result === 'PASS').length} · FAIL ${failed} · SKIP ${rows.filter(r => r.result === 'SKIP').length}`)
  process.exit(failed ? 1 : 0)
}

main().catch(e => { console.error(clean(e?.message)); process.exit(4) })
