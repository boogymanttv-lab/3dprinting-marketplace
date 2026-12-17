// 005J Phase 3b: REAL Stripe Sandbox events -> the app's own webhook routes (the Stripe CLI relay is not installed, so this does the relay's job).
//   node scripts/sandbox-webhook-replay.mjs refund <ch_...> <amount_cents> [with_fee]   creates a real SANDBOX refund (platform sk_test_ key)
//   node scripts/sandbox-webhook-replay.mjs thin <acct_...> [count]                       Phase 6: real v2 account events -> /api/stripe/connect/thin-webhook
//   node scripts/sandbox-webhook-replay.mjs replay <acct_...> <ch_...>                   re-delivers the real events about that charge, re-signed with the LOCAL test secrets
// Test mode only. Events are fetched from Stripe's authenticated API (so they are Stripe's own payloads), then signed with the secrets given to the local
// app through PRINTINGBG_SANDBOX_WEBHOOK_SECRET / PRINTINGBG_SANDBOX_CONNECT_WEBHOOK_SECRET (exactly what the existing relay does after verifying upstream).
import { readFileSync } from 'node:fs'
import Stripe from 'stripe'
const R = new URL('../', import.meta.url).pathname.replace(/^\/(\w:)/, '$1')
const env = Object.fromEntries(readFileSync(R + '.env.development.local', 'utf8').split(/\r?\n/).filter(l => /^[A-Z_0-9]+=/.test(l)).map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=')+1).replace(/^["']|["']$/g, '')]))
const KEY = env.PRINTINGBG_STRIPE_SANDBOX_KEY
if (!/^sk_test_/.test(KEY ?? '') || env.PRINTINGBG_SANDBOX_SUPABASE_REF === 'gyzjiwuaczfjrkztwjzm') throw new Error('Refusing: Sandbox only')
const stripe = new Stripe(KEY), app = process.env.APP_URL ?? 'http://127.0.0.1:3300'
const [cmd, a, b, c] = process.argv.slice(2)
if (cmd === 'refund') {
  const r = await stripe.refunds.create({ charge: a, amount: Number(b), ...(c === 'with_fee' ? { refund_application_fee: true } : {}) }, { stripeAccount: process.env.ACCT, idempotencyKey: `sbx-recon-${a}-${b}-${c ?? 'nofee'}` })
  console.log('refund', r.id, r.status, r.amount)
} else if (cmd === 'replay') {
  const secrets = { platform: process.env.PRINTINGBG_SANDBOX_WEBHOOK_SECRET, connect: process.env.PRINTINGBG_SANDBOX_CONNECT_WEBHOOK_SECRET }
  if (!secrets.platform?.startsWith('whsec_') || !secrets.connect?.startsWith('whsec_')) throw new Error('Local test secrets missing')
  const since = Math.floor(Date.now() / 1000) - 86400 * 20
  const wanted = []
  for (const type of ['checkout.session.completed', 'charge.refunded']) {
    const list = await stripe.events.list({ type, created: { gte: since }, limit: 100 }, { stripeAccount: a })
    wanted.push(...list.data.filter(e => type === 'checkout.session.completed' ? false : e.data.object.id === b))
  }
  // the Checkout event that produced this charge: match by payment intent of the charge
  const ch = await stripe.charges.retrieve(b, {}, { stripeAccount: a })
  const sess = await stripe.events.list({ type: 'checkout.session.completed', created: { gte: since }, limit: 100 }, { stripeAccount: a })
  wanted.push(...sess.data.filter(e => e.data.object.payment_intent === ch.payment_intent))
  for (const type of ['application_fee.refunded', 'application_fee.created']) {
    const list = await stripe.events.list({ type, created: { gte: since }, limit: 100 })
    wanted.push(...list.data.filter(e => (e.data.object.charge ?? e.data.object.fee?.charge) === b || e.data.object.fee === ch.application_fee || e.data.object.id === ch.application_fee))
  }
  for (const e of wanted.sort((x, y) => x.created - y.created)) {
    const raw = JSON.stringify(e), connected = Boolean(e.account)
    const header = Stripe.webhooks.generateTestHeaderString({ payload: raw, secret: connected ? secrets.connect : secrets.platform })
    const res = await fetch(app + (connected ? '/api/stripe/connect/webhook' : '/api/stripe/webhook'), { method: 'POST', headers: { 'content-type': 'application/json', 'stripe-signature': header }, body: raw })
    console.log(e.type, e.id.slice(0, 12), res.status); await res.body?.cancel()
  }
  if (!wanted.length) console.log('no events found')
} else if (cmd === 'thin') {
  // Phase 6: the real v2 account events (thin notifications) of a connected account, re-signed with the LOCAL thin secret and delivered twice.
  //   node scripts/sandbox-webhook-replay.mjs thin <acct_...> [count]
  const secret = process.env.PRINTINGBG_SANDBOX_THIN_WEBHOOK_SECRET
  if (!secret?.startsWith('whsec_')) throw new Error('Local thin test secret missing')
  const events = await stripe.v2.core.events.list({ object_id: a, limit: Number(b ?? 3) }, { apiVersion: '2026-11-18.endive' })
  for (const e of events.data) for (const round of [1, 2]) {
    const raw = JSON.stringify({ id: e.id, object: 'v2.core.event', type: e.type, livemode: false, created: e.created, related_object: e.related_object })
    const header = Stripe.webhooks.generateTestHeaderString({ payload: raw, secret })
    const res = await fetch(app + '/api/stripe/connect/thin-webhook', { method: 'POST', headers: { 'content-type': 'application/json', 'stripe-signature': header }, body: raw })
    console.log(e.type, e.id.slice(0, 14), 'delivery', round, res.status); await res.body?.cancel()
  }
} else throw new Error('usage: refund|replay|thin')
