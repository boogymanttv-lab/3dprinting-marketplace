import type Stripe from 'stripe'
import type { authenticated } from '../stripe'
import { BillingError, check, livePilotAllows, objectId, priceMatches } from './policy'
import { catalogAmount, PLAN_RANK, priceForPlan, type PaidPlanId } from './prices'
import { BINDING_COLUMNS, syncSubscription, type SubscriptionBinding } from './subscription-state'
import { catalogPlan, isPaidPlanId } from '../plans/catalog'

// Mission 005H: the seller's subscription actions. Every action:
//   * acts only on the caller's own current subscription (looked up by the signed-in user, never by an id from the browser);
//   * re-checks the binding against Stripe (customer, metadata, livemode, item, price) before changing anything;
//   * uses an idempotency key derived from a database row, so a repeated click or a retried request never charges twice;
//   * changes no right itself: rights follow the paid invoice through apply_subscription_state().
// In Live every action is refused unless the subscriptions flag and the pilot list allow the shop (the flags are false in Production).

type Ctx = Awaited<ReturnType<typeof authenticated>>

// The plan-change functions refuse a change the seller cannot make now (another change is in progress, the quote expired, ...) with
// a Bulgarian message and SQLSTATE P0001. That is the seller's answer (409), not a failure of the payment service (503).
async function refusable<T>(call: PromiseLike<{ data: T; error: { code?: string; message: string } | null }>) {
  const { data, error } = await call
  if (error) {
    if (error.code === 'P0001' && /[А-Яа-я]/.test(error.message)) throw new BillingError(409, error.message)
    throw error
  }
  return data
}
export type CurrentSubscription = {
  checkout_id: string; user_id: string; shop_id: string; customer: string; subscription: string; item_id: string | null; status: string
  price_id: string | null; price_plan_id: string | null; plan_id: string | null; paid_until: string | null; current_period_start: string | null
  current_period_end: string | null; cancel_at_period_end: boolean; pending_plan_id: string | null; pending_expires_at: string | null
  last_event: string | number | null
  schedule_id: string | null; scheduled_plan_id: string | null; scheduled_at: string | null; latest_invoice: string | null
  latest_invoice_status: string | null; ended_at: string | null
}

export function subscriptionsAllowed(live: boolean, shopId: string) {
  return !live || livePilotAllows(process.env, 'SUBSCRIPTIONS', shopId)
}

export async function currentSubscription(ctx: Pick<Ctx, 'admin' | 'user'>) {
  const { data } = await ctx.admin.from('billing_subscriptions').select('*').eq('user_id', ctx.user.id)
    .not('status', 'in', '(canceled,incomplete_expired)').maybeSingle().throwOnError()
  return (data as CurrentSubscription | null) ?? null
}

async function binding(ctx: Ctx, s: CurrentSubscription) {
  const { data } = await ctx.admin.from('billing_checkouts').select(BINDING_COLUMNS).eq('id', s.checkout_id).single().throwOnError()
  const b = data as SubscriptionBinding
  check(b.user_id === ctx.user.id && b.kind === 'subscription' && b.customer === s.customer && b.subscription === s.subscription, 403)
  return b
}

// The Stripe price of a plan must be the configured one, active, monthly, EUR, with the catalog amount and (Live) an approved offer.
export async function verifiedPlanPrice(ctx: Pick<Ctx, 'stripe' | 'live' | 'admin'>, plan: PaidPlanId) {
  const priceId = priceForPlan(process.env, plan)
  const amount = catalogAmount(plan)
  if (ctx.live) {
    const { data } = await ctx.admin.from('billing_live_offers').select('amount').eq('id', plan).eq('approved', true).maybeSingle().throwOnError()
    check(data?.amount === amount, 503, 'Планът още не е одобрен за плащане.')
  }
  const price = await ctx.stripe.prices.retrieve(priceId, { expand: ['product'] })
  const product = price.product as Stripe.Product | Stripe.DeletedProduct
  check(priceMatches(price, priceId, amount, Boolean(ctx.live)) && typeof product === 'object' && !product.deleted && product.active &&
    product.livemode === Boolean(ctx.live) && catalogPlan(plan)!.stripeProductNames.includes(product.name), 503)
  return priceId
}

async function liveSubscription(ctx: Ctx, s: CurrentSubscription, b: SubscriptionBinding) {
  const sub = await ctx.stripe.subscriptions.retrieve(s.subscription)
  check(sub.livemode === Boolean(ctx.live) && sub.metadata.printingbg_ref === b.id && objectId(sub.customer) === s.customer &&
    sub.items.data.length === 1 && sub.items.data[0].id === s.item_id, 409, 'Абонаментът в Stripe се различава. Опитай отново след малко.')
  return sub
}

async function sync(ctx: Ctx, b: SubscriptionBinding, subId: string, type: string) {
  return syncSubscription(ctx, b, subId, { eventId: `app:${type}:${subId}:${Date.now()}`, type: 'app.' + type, created: Math.floor(Date.now() / 1000) })
}

function own(ctx: Ctx, s: CurrentSubscription | null) {
  check(s, 404, 'Няма активен абонамент.')
  check(subscriptionsAllowed(Boolean(ctx.live), s.shop_id), 403, 'Платените абонаменти още не са включени.')
  return s
}

// ---------- preview (quote) of an upgrade or a downgrade
export async function previewChange(ctx: Ctx, toPlan: unknown, attempt: unknown) {
  check(isPaidPlanId(toPlan) && typeof attempt === 'string' && /^[0-9a-f-]{36}$/i.test(attempt))
  const s = own(ctx, await currentSubscription(ctx))
  check(s.plan_id && s.status === 'active' && toPlan !== s.plan_id, 409, 'Абонаментът не позволява тази смяна сега.')
  const kind = PLAN_RANK[toPlan] > PLAN_RANK[s.plan_id] ? 'upgrade' : 'downgrade'
  const b = await binding(ctx, s)
  const sub = await liveSubscription(ctx, s, b)
  check(sub.status === 'active' && !sub.pending_update, 409, 'Има незавършено плащане по абонамента.')
  const price = await verifiedPlanPrice(ctx, toPlan as PaidPlanId)
  const item = sub.items.data[0]
  const nextAmount = catalogAmount(toPlan)
  let amountDue = 0
  let prorationDate: number | null = null
  let affected = 0
  if (kind === 'upgrade') {
    prorationDate = Math.floor(Date.now() / 1000)
    // Sandbox only: a subscription on a Stripe test clock lives at the clock's time, so the proration is computed at that time (a date
    // after the clock's time leaves small proration items for the next invoice). Live subscriptions have no test clock.
    const clock = sub.test_clock
    if (!ctx.live && clock) prorationDate = (typeof clock === 'string' ? await ctx.stripe.testHelpers.testClocks.retrieve(clock) : clock).frozen_time
    const preview = await ctx.stripe.invoices.createPreview({
      customer: s.customer, subscription: sub.id,
      subscription_details: { items: [{ id: item.id, price }], proration_behavior: 'always_invoice', proration_date: prorationDate },
    })
    check(preview.currency === 'eur' && Number.isSafeInteger(preview.amount_due) && preview.amount_due >= 0 && preview.amount_due <= nextAmount, 503)
    amountDue = preview.amount_due
  } else {
    const { data: cap } = await ctx.admin.rpc('shop_cap_with_offer', { p_shop: s.shop_id, p_offer: toPlan }).throwOnError()
    const { count } = await ctx.admin.from('listings').select('id', { count: 'exact', head: true }).eq('shop_id', s.shop_id)
      .eq('is_active', true).eq('is_request_order', false).throwOnError()
    affected = cap === null ? 0 : Math.max(0, (count ?? 0) - (cap as number))
  }
  const effectiveAt = new Date(item.current_period_end * 1000).toISOString()
  const changeId = await refusable(ctx.admin.rpc('billing_change_quote', {
    p_user: ctx.user.id, p_kind: kind, p_to_plan: toPlan, p_to_price: price, p_attempt: attempt, p_proration_date: prorationDate,
    p_quoted: amountDue, p_next_amount: nextAmount, p_effective_at: effectiveAt,
  }))
  const from = catalogPlan(s.plan_id)!
  const to = catalogPlan(toPlan)!
  return {
    changeId, kind,
    current: { plan: from.id, name: from.name, amount: from.priceCents, maxListings: from.maxListings },
    target: { plan: to.id, name: to.name, amount: to.priceCents, maxListings: to.maxListings },
    amountDue, nextAmount, nextPaymentAt: effectiveAt, effectiveAt, affected,
  }
}

// ---------- confirmation
export async function confirmChange(ctx: Ctx, changeId: unknown) {
  check(typeof changeId === 'string' && /^[0-9a-f-]{36}$/i.test(changeId))
  const s = own(ctx, await currentSubscription(ctx))
  const b = await binding(ctx, s)
  const claim = await refusable(ctx.admin.rpc('billing_change_claim', { p_user: ctx.user.id, p_change: changeId }))
  const c = claim as { claimed: boolean; state: string; kind: 'upgrade' | 'downgrade'; subscription: string; item: string; to_price: string
    from_price: string; proration_date: number | null; period_end: string }
  if (!c.claimed) return changeStatus(ctx, changeId)  // repeated click: report, never repeat the Stripe call
  check(c.subscription === s.subscription && c.item === s.item_id, 409)
  const finish = (state: string, invoice: string | null, schedule: string | null, error: string | null) =>
    ctx.admin.rpc('billing_change_result', { p_change: changeId, p_state: state, p_invoice: invoice, p_schedule: schedule, p_error: error }).throwOnError()
  try {
    if (c.kind === 'upgrade') {
      const updated = await ctx.stripe.subscriptions.update(c.subscription, {
        items: [{ id: c.item, price: c.to_price }], proration_behavior: 'always_invoice', proration_date: c.proration_date ?? undefined,
        payment_behavior: 'pending_if_incomplete', expand: ['latest_invoice'],
      }, { idempotencyKey: 'plan-change-' + changeId })
      const invoice = updated.latest_invoice && typeof updated.latest_invoice !== 'string' ? updated.latest_invoice : null
      if (updated.pending_update) {
        await finish('pending_payment', invoice?.id ?? null, null, invoice?.status === 'open' ? 'payment incomplete' : null)
        await sync(ctx, b, c.subscription, 'upgrade')
        return { state: 'pending_payment', payUrl: invoice?.status === 'open' ? invoice.hosted_invoice_url ?? null : null }
      }
      // Stripe applied the update, i.e. the proration invoice was paid. The right follows that paid invoice (sync also notifies);
      // the change is closed here only if the sync did not already close it.
      await sync(ctx, b, c.subscription, 'upgrade')
      await finish('applied', invoice?.id ?? null, null, null)
      return changeStatus(ctx, changeId)
    }
    // downgrade: a subscription schedule switches the price at the end of the paid period; nothing is charged or refunded now
    const sub = await ctx.stripe.subscriptions.retrieve(c.subscription)
    check(!sub.schedule && !sub.cancel_at_period_end && sub.items.data[0].price.id === c.from_price, 409, 'Абонаментът се промени. Опитай отново.')
    const schedule = await ctx.stripe.subscriptionSchedules.create({ from_subscription: c.subscription }, { idempotencyKey: 'plan-change-schedule-' + changeId })
    const phase = schedule.phases[0]
    check(schedule.phases.length === 1 && phase.end_date === sub.items.data[0].current_period_end, 503)
    const metadata = { printingbg_ref: b.id }
    await ctx.stripe.subscriptionSchedules.update(schedule.id, {
      end_behavior: 'release',
      phases: [
        { items: [{ price: c.from_price, quantity: 1 }], start_date: phase.start_date, end_date: phase.end_date, proration_behavior: 'none', metadata },
        { items: [{ price: c.to_price, quantity: 1 }], duration: { interval: 'month', interval_count: 1 }, proration_behavior: 'none', metadata },
      ],
    }, { idempotencyKey: 'plan-change-phases-' + changeId })
    await finish('scheduled', null, schedule.id, null)
    await sync(ctx, b, c.subscription, 'downgrade')
    return changeStatus(ctx, changeId)
  } catch (error) {
    const stripeError = error as { type?: string; message?: string; code?: string }
    if (stripeError?.type?.startsWith('Stripe')) {
      // Stripe refused (card declined, invalid request): nothing was changed. Re-read Stripe to be sure before recording a failure.
      const fresh = await ctx.stripe.subscriptions.retrieve(c.subscription)
      if (fresh.items.data[0].price.id === c.to_price || fresh.pending_update || fresh.schedule) {
        await sync(ctx, b, c.subscription, 'recover')
        return changeStatus(ctx, changeId)
      }
      await finish('failed', null, null, stripeError.code ?? 'stripe_error')
      return { state: 'failed', error: 'Плащането не беше прието. Планът ти остава непроменен.' }
    }
    throw error
  }
}

export async function changeStatus(ctx: Ctx, changeId: string) {
  const { data } = await ctx.admin.from('billing_plan_changes').select('id,kind,state,to_plan,quoted_amount,effective_at,invoice,error')
    .eq('id', changeId).eq('user_id', ctx.user.id).maybeSingle().throwOnError()
  check(data, 404)
  let payUrl: string | null = null
  if (data.state === 'pending_payment' && data.invoice) {
    const inv = await ctx.stripe.invoices.retrieve(data.invoice)
    if (inv.status === 'open' && objectId(inv.customer)) payUrl = inv.hosted_invoice_url ?? null
  }
  return { state: data.state as string, kind: data.kind as string, toPlan: data.to_plan as string, payUrl }
}

// ---------- scheduled downgrade: cancel
export async function cancelDowngrade(ctx: Ctx) {
  const s = own(ctx, await currentSubscription(ctx))
  check(s.schedule_id, 409, 'Няма насрочена смяна.')
  const b = await binding(ctx, s)
  const schedule = await ctx.stripe.subscriptionSchedules.retrieve(s.schedule_id)
  check(objectId(schedule.subscription) === s.subscription && objectId(schedule.customer) === s.customer, 409)
  if (['active', 'not_started'].includes(schedule.status)) {
    await ctx.stripe.subscriptionSchedules.release(schedule.id, {}, { idempotencyKey: 'release-' + schedule.id })
  }
  await ctx.admin.rpc('billing_downgrade_canceled', { p_user: ctx.user.id, p_schedule: schedule.id }).throwOnError()
  await sync(ctx, b, s.subscription, 'downgrade-cancel')
  return { ok: true }
}

// ---------- cancel at period end / resume
export async function setCancelAtPeriodEnd(ctx: Ctx, cancel: boolean) {
  const s = own(ctx, await currentSubscription(ctx))
  const b = await binding(ctx, s)
  const sub = await liveSubscription(ctx, s, b)
  check(!['canceled', 'incomplete_expired'].includes(sub.status), 409)
  if (cancel) {
    check(!sub.pending_update, 409, 'Има незавършено плащане по абонамента.')
    if (sub.schedule) {  // a scheduled downgrade is dropped: the subscription simply ends at the end of the paid period
      const id = objectId(sub.schedule)!
      await ctx.stripe.subscriptionSchedules.release(id, {}, { idempotencyKey: 'release-' + id })
      await ctx.admin.rpc('billing_downgrade_canceled', { p_user: ctx.user.id, p_schedule: id }).throwOnError()
    }
  }
  if (sub.cancel_at_period_end !== cancel) {
    // the key repeats for a double click (same recorded state) but not for a later cancel after a resume: the recorded state version
    // (last_event) moves with every change, while the period and the flag alone repeat within one period
    await ctx.stripe.subscriptions.update(sub.id, { cancel_at_period_end: cancel },
      { idempotencyKey: `cancel-${sub.id}-${cancel}-${s.last_event ?? ''}` })
  }
  await sync(ctx, b, sub.id, cancel ? 'cancel' : 'resume')
  return { ok: true }
}

// ---------- invoices and payment
export async function invoiceHistory(ctx: Ctx, s: CurrentSubscription | null, customer: string | null) {
  if (!customer) return []
  const list = await ctx.stripe.invoices.list({ customer, limit: 12, ...(s ? { subscription: s.subscription } : {}) })
  return list.data.filter(inv => inv.livemode === Boolean(ctx.live) && inv.status !== 'draft').map(inv => ({
    id: inv.id, number: inv.number, created: inv.created, total: inv.total, currency: inv.currency, status: inv.status,
    reason: inv.billing_reason, url: inv.hosted_invoice_url ?? null, pdf: inv.invoice_pdf ?? null,
  }))
}

// Stripe-hosted page of the open invoice (failed renewal or an upgrade waiting for payment / 3D Secure). Card data never touches the app.
export async function openInvoiceUrl(ctx: Ctx) {
  const s = own(ctx, await currentSubscription(ctx))
  check(s.latest_invoice, 404, 'Няма неплатена фактура.')
  const inv = await ctx.stripe.invoices.retrieve(s.latest_invoice)
  check(objectId(inv.customer) === s.customer && inv.livemode === Boolean(ctx.live) && inv.status === 'open' && inv.hosted_invoice_url, 404, 'Няма неплатена фактура.')
  return { url: inv.hosted_invoice_url }
}

// After returning from Stripe (Checkout, hosted invoice page, portal): re-read Stripe and apply. A redirect alone never grants anything.
export async function refreshFromStripe(ctx: Ctx) {
  const s = await currentSubscription(ctx)
  if (s) {
    const b = await binding(ctx, s)
    await sync(ctx, b, s.subscription, 'refresh')
    return { ok: true }
  }
  const { data } = await ctx.admin.from('billing_checkouts').select(BINDING_COLUMNS).eq('user_id', ctx.user.id).eq('kind', 'subscription')
    .in('state', ['pending', 'paid']).order('created_at', { ascending: false }).limit(1).maybeSingle().throwOnError()
  const b = data as SubscriptionBinding | null
  if (!b?.session_id) return { ok: true }
  const session = await ctx.stripe.checkout.sessions.retrieve(b.session_id)
  check(session.livemode === Boolean(ctx.live) && session.metadata?.printingbg_ref === b.id && objectId(session.customer) === b.customer, 503)
  const subId = objectId(session.subscription)
  if (session.status === 'complete' && subId) await sync(ctx, b, subId, 'checkout-return')
  return { ok: true }
}
