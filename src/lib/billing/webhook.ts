import Stripe from 'stripe'
import { billingResponse, billing, type BillingContext } from '../stripe'
import { BillingError, check, liveSnapshotVersion, objectId, stripeEnv } from './policy'
import { refreshMappedAccount } from './connect'
import { catalogPlan } from '../plans/catalog'

type Binding = {
  id: string; kind: 'order_payment' | 'subscription'
  account_id: string | null; session_id: string; amount: number; fee: number
  price_id: string | null; customer: string | null; subscription: string | null; shop_id?: string | null; plan_id?: string | null
}

type Snapshot = Record<string, unknown> & { action: string }

export function verifyEvent(raw: string, signature: string, connected: boolean, env: NodeJS.ProcessEnv) {
  const platformKey = stripeEnv(env, 'WEBHOOK_SECRET')
  const connectKey = stripeEnv(env, 'CONNECT_WEBHOOK_SECRET')
  check(platformKey && connectKey && platformKey.startsWith('whsec_') && connectKey.startsWith('whsec_') && platformKey !== connectKey, 503)
  if (env.STRIPE_MODE === 'live') {
    check(![platformKey, connectKey].includes(env.STRIPE_WEBHOOK_SECRET ?? '') &&
      ![platformKey, connectKey].includes(env.PRINTINGBG_SANDBOX_WEBHOOK_SECRET ?? '') &&
      ![platformKey, connectKey].includes(env.PRINTINGBG_SANDBOX_CONNECT_WEBHOOK_SECRET ?? '') &&
      ![platformKey, connectKey].includes(env.PRINTINGBG_SANDBOX_THIN_WEBHOOK_SECRET ?? ''), 503)
  }
  let event: Stripe.Event
  try {
    event = Stripe.webhooks.constructEvent(raw, signature, connected ? connectKey : platformKey)
  } catch {
    throw new BillingError(400, 'Невалиден подпис.')
  }
  const live = env.STRIPE_MODE === 'live'
  check(event.livemode === live && Boolean(event.account) === connected &&
    (!live || event.api_version === liveSnapshotVersion))
  return event
}

export function paymentSnapshot(b: Binding, session: Stripe.Checkout.Session, live = false): Snapshot {
  check(session.mode === 'payment' && session.currency === 'eur' && session.amount_total === b.amount)
  if (session.status === 'expired') return { action: 'expired' }
  if (session.payment_status !== 'paid') return { action: 'observe' }
  const pi = session.payment_intent
  check(session.status === 'complete' && pi && typeof pi !== 'string' && pi.livemode === live &&
    pi.metadata.printingbg_ref === b.id && pi.status === 'succeeded' && pi.currency === 'eur' &&
    pi.amount === b.amount && pi.amount_received === b.amount && !pi.transfer_data &&
    (pi.application_fee_amount ?? 0) === b.fee && pi.latest_charge)
  return { action: 'pay', intent: pi.id, fee: b.fee, charge: objectId(pi.latest_charge) }
}

export function subscriptionSnapshot(b: Binding, sub: Stripe.Subscription, live = false): Snapshot {
  const item = sub.items.data[0]
  check(sub.livemode === live && sub.metadata.printingbg_ref === b.id && objectId(sub.customer) === b.customer &&
    (!b.subscription || b.subscription === sub.id) && sub.currency === 'eur' &&
    sub.items.data.length === 1 && !sub.items.has_more && item.quantity === 1 &&
    item.price.id === b.price_id && item.price.livemode === live && item.price.unit_amount === b.amount &&
    item.price.currency === 'eur' && item.price.recurring?.interval === 'month' && item.price.recurring.interval_count === 1)
  const info = {
    subscription: sub.id, customer: b.customer, price: b.price_id, status: sub.status,
    cancel_at_end: sub.cancel_at_period_end, cancel_at: sub.cancel_at,
  }
  if (['canceled', 'incomplete_expired'].includes(sub.status)) return { ...info, action: 'cancel' }
  const invoice = sub.latest_invoice
  check(invoice && typeof invoice !== 'string' && invoice.livemode === live &&
    objectId(invoice.customer) === b.customer && invoice.currency === 'eur' && invoice.total === b.amount)
  const record = { ...info, object_id: invoice.id, invoice_status: invoice.status, paid: invoice.amount_paid }
  if (sub.status !== 'active' || invoice.status !== 'paid') return { ...record, action: 'delinquent' }
  check(invoice.amount_paid === b.amount && invoice.amount_remaining === 0 &&
    invoice.lines.data.some(line => line.period.end === item.current_period_end && line.amount === b.amount))
  return { ...record, action: 'activate', until: item.current_period_end }
}

async function binding(ctx: BillingContext, ref?: string) {
  if (!ref) return null
  const { data } = await ctx.admin.from('billing_checkouts').select(
    'id,kind,account_id,session_id,amount,fee,price_id,customer,subscription,shop_id,plan_id',
  ).eq('id', ref).maybeSingle().throwOnError()
  if (!data) return null
  check(data.session_id, 503)
  return data as Binding
}

async function record(ctx: BillingContext, event: Stripe.Event, b: Binding, snapshot: Snapshot) {
  await ctx.admin.rpc('apply_billing_event', {
    p_account: b.account_id ?? ctx.platform, p_event: event.id, p_type: event.type,
    p_created: event.created, p_ref: b.id,
    p_data: { ...snapshot, amount: b.amount, currency: 'eur', session: b.session_id },
  }).throwOnError()
}

async function reconcile(ctx: BillingContext, event: Stripe.Event, b: Binding, subId?: string) {
  check(b.account_id === (event.account ?? null))
  const session = await ctx.stripe.checkout.sessions.retrieve(b.session_id, {
    expand: ['payment_intent'],
  }, { stripeAccount: b.account_id ?? undefined })
  check(session.livemode === Boolean(ctx.live) && session.id === b.session_id && session.metadata?.printingbg_ref === b.id &&
    session.currency === 'eur' && session.amount_total === b.amount)
  if (b.kind !== 'subscription') {
    const snapshot = paymentSnapshot(b, session, ctx.live)
    if (snapshot.action === 'observe' && event.type === 'checkout.session.async_payment_failed') snapshot.action = 'failed'
    return record(ctx, event, b, snapshot)
  }
  check(session.mode === 'subscription' && objectId(session.customer) === b.customer)
  if (session.status === 'expired') return record(ctx, event, b, { action: 'expired' })
  const id = objectId(session.subscription)
  if (!id || session.status !== 'complete') {
    // Stripe may deliver an invoice before it closes Checkout. Request a retry.
    check(!subId, 503)
    return record(ctx, event, b, { action: 'observe' })
  }
  check(!subId || subId === id)
  const sub = await ctx.stripe.subscriptions.retrieve(id, { expand: ['latest_invoice'] })
  const snapshot = subscriptionSnapshot(b, sub, ctx.live)
  if (snapshot.action === 'activate') check(session.payment_status === 'paid', 503)
  await record(ctx, event, b, snapshot)
  await notifySubscription(ctx, event, b, sub, snapshot)
}

// In-platform + e-mail notification for the seller (005G). Keyed by the Stripe event id (or the period end), so duplicate and late webhooks
// never create a second one. A notification problem must never fail or block the billing record above, so errors are only logged.
async function notifySubscription(ctx: BillingContext, event: Stripe.Event, b: Binding, sub: Stripe.Subscription, snapshot: Snapshot) {
  if (!b.shop_id) return
  try {
    const plan = catalogPlan(b.plan_id)
    const item = sub.items.data[0]
    const until = item?.current_period_end ? new Date(item.current_period_end * 1000).toISOString() : null
    let kind: 'upgrade_ok' | 'payment_failed' | 'subscription_expiring' | null = null
    let key = ''
    if (snapshot.action === 'activate' && event.type === 'invoice.paid') { kind = 'upgrade_ok'; key = `sub:ok:${b.id}` }  // once per subscription: renewals do not notify
    else if (snapshot.action === 'delinquent' && (event.type === 'invoice.payment_failed' || event.type === 'customer.subscription.updated')) { kind = 'payment_failed'; key = `sub:fail:${b.id}:${event.id}` }
    if (!kind && event.type === 'customer.subscription.updated' && sub.cancel_at_period_end && item) { kind = 'subscription_expiring'; key = `sub:exp:${b.id}:${item.current_period_end}` }
    if (!kind) return
    const { error } = await ctx.admin.rpc('plan_notify', { p_shop: b.shop_id, p_kind: kind, p_key: key,
      p_payload: { plan_id: b.plan_id, plan_name: plan?.name ?? b.plan_id, max_listings: plan?.maxListings ?? null, until } })
    if (error) console.error('[billing/webhook] plan notification skipped:', error.code)
  } catch {
    console.error('[billing/webhook] plan notification skipped')
  }
}

// The fee belongs to the platform. Its originating charge belongs to the seller.
// Match both to the same Checkout even if the adjustment arrives before completion.
async function adjustment(ctx: BillingContext, event: Stripe.Event, chargeId: string,
  account?: string, fee?: Stripe.ApplicationFee, dispute?: Stripe.Dispute) {
  const opts = { stripeAccount: account }
  const charge = await ctx.stripe.charges.retrieve(chargeId, {}, opts)
  const intent = objectId(charge.payment_intent)
  if (!intent) return
  const pi = await ctx.stripe.paymentIntents.retrieve(intent, {}, opts)
  let b = await binding(ctx, pi.metadata.printingbg_ref)
  if (!b && !account) {
    const payments = await ctx.stripe.invoicePayments.list({
      payment: { type: 'payment_intent', payment_intent: intent }, status: 'paid', limit: 2,
    })
    if (payments.data.length !== 1) return
    const invoice = await ctx.stripe.invoices.retrieve(objectId(payments.data[0].invoice)!)
    const subId = objectId(invoice.parent?.subscription_details?.subscription)
    if (!subId) return
    const sub = await ctx.stripe.subscriptions.retrieve(subId)
    b = await binding(ctx, sub.metadata.printingbg_ref)
    if (!b) return
    check(invoice.livemode === Boolean(ctx.live) && sub.livemode === Boolean(ctx.live) && b.kind === 'subscription' &&
      b.subscription === sub.id && b.customer === objectId(invoice.customer), 503)
  }
  if (!b) return
  check(b.account_id === (account ?? null) && pi.livemode === Boolean(ctx.live) && charge.livemode === Boolean(ctx.live) &&
    charge.currency === 'eur' && charge.amount === b.amount && charge.paid &&
    objectId(pi.latest_charge) === charge.id && pi.status === 'succeeded' &&
    pi.amount_received === b.amount && pi.currency === 'eur')
  if (b.kind !== 'subscription') {
    const session = await ctx.stripe.checkout.sessions.retrieve(b.session_id, {}, opts)
    check(session.livemode === Boolean(ctx.live) && objectId(session.payment_intent) === intent && session.payment_status === 'paid', 503)
  }
  const common = { action: 'observe', charge: charge.id, intent }
  if (fee) {
    const chargeFee = objectId(charge.application_fee)
    // Stripe can publish the fee before its reference is visible on the connected charge.
    check(b.kind === 'order_payment' && fee.livemode === Boolean(ctx.live) && fee.currency === 'eur' &&
      fee.amount === b.fee && pi.application_fee_amount === b.fee && !pi.transfer_data &&
      objectId(fee.account) === b.account_id && objectId(fee.charge) === charge.id &&
      (!chargeFee || chargeFee === fee.id) &&
      (charge.application_fee_amount == null || charge.application_fee_amount === b.fee) &&
      Number.isInteger(fee.amount_refunded) && fee.amount_refunded >= 0 && fee.amount_refunded <= fee.amount, 503)
    return record(ctx, event, b, { ...common, object_id: fee.id,
      fee: fee.amount, fee_refunded: fee.amount_refunded, net_fee: fee.amount - fee.amount_refunded })
  }
  if (dispute) {
    check(dispute.livemode === Boolean(ctx.live) && dispute.currency === 'eur' && dispute.amount <= b.amount)
    return record(ctx, event, b, { ...common, object_id: dispute.id,
      disputed: dispute.amount, status: dispute.status, balance_changes: dispute.balance_transactions.map(
        t => ({ id: t.id, currency: t.currency, net: t.net })) })
  }
  return record(ctx, event, b, { ...common, object_id: charge.id,
    refunded: charge.amount_refunded, full: charge.refunded })
}

export async function handleEvent(ctx: BillingContext, event: Stripe.Event) {
  check(event.livemode === Boolean(ctx.live))
  const { stripe } = ctx
  switch (event.type) {
    case 'account.updated': {
      check(event.account && event.data.object.id === event.account)
      return refreshMappedAccount(ctx, event.account)
    }
    case 'checkout.session.completed':
    case 'checkout.session.expired':
    case 'checkout.session.async_payment_failed':
    case 'checkout.session.async_payment_succeeded': {
      const session = event.data.object
      const b = await binding(ctx, session.metadata?.printingbg_ref)
      if (!b) return
      check(b.session_id === session.id)
      return reconcile(ctx, event, b)
    }
    case 'payment_intent.payment_failed': {
      const pi = event.data.object
      const b = await binding(ctx, pi.metadata.printingbg_ref)
      if (!b) return
      check(b.account_id === (event.account ?? null) && pi.amount === b.amount && pi.currency === 'eur')
      const session = await stripe.checkout.sessions.retrieve(b.session_id, {}, { stripeAccount: event.account })
      if (objectId(session.payment_intent) !== pi.id) return
      // A declined card can still be replaced within the same Checkout.
      return record(ctx, event, b, { action: 'observe', declined: true, intent: pi.id })
    }
    case 'invoice.paid':
    case 'invoice.payment_failed':
    case 'customer.subscription.updated':
    case 'customer.subscription.deleted': {
      check(!event.account)
      const obj = event.data.object
      const subId = obj.object === 'invoice' ? objectId(obj.parent?.subscription_details?.subscription) : obj.id
      if (!subId) return
      const sub = await stripe.subscriptions.retrieve(subId)
      const b = await binding(ctx, sub.metadata.printingbg_ref)
      if (!b) return
      check(b.kind === 'subscription')
      return reconcile(ctx, event, b, subId)
    }
    case 'charge.refunded':
      return adjustment(ctx, event, event.data.object.id, event.account)
    case 'charge.dispute.created':
    case 'charge.dispute.updated':
    case 'charge.dispute.closed':
    case 'charge.dispute.funds_withdrawn':
    case 'charge.dispute.funds_reinstated': {
      const dispute = await stripe.disputes.retrieve(event.data.object.id, {}, { stripeAccount: event.account })
      return adjustment(ctx, event, objectId(dispute.charge)!, event.account, undefined, dispute)
    }
    case 'application_fee.created':
    case 'application_fee.refunded':
    case 'application_fee.refund.updated': {
      check(!event.account)
      const obj = event.data.object
      const fee = await stripe.applicationFees.retrieve(obj.object === 'fee_refund' ? objectId(obj.fee)! : obj.id)
      return adjustment(ctx, event, objectId(fee.charge)!, objectId(fee.account), fee)
    }
  }
}

export function webhook(request: Request, connected: boolean, live = false) {
  return billingResponse(async () => {
    check(process.env.STRIPE_MODE === (live ? 'live' : 'sandbox'), 404)
    const event = verifyEvent(await request.text(), request.headers.get('stripe-signature') ?? '', connected, process.env)
    await handleEvent(await billing(), event)
    return { received: true }
  })
}
