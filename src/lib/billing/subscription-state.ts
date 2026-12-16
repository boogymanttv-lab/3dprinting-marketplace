import type Stripe from 'stripe'
import type { BillingContext } from '../stripe'
import { check, objectId } from './policy'
import { catalogAmount, PLAN_RANK, planForPrice, type PaidPlanId } from './prices'
import { syncPublicListings } from '../cache-sync'

// Mission 005H. The subscription state of the app is always rebuilt from Stripe objects the server has just re-read (never from a webhook
// payload alone, never from a redirect). Rights come only from a PAID invoice: the plan of the paid line that covers the latest period end,
// until that period end. An unpaid upgrade (pending update), a failed renewal or an open invoice never raises or extends a right.

export type SubscriptionBinding = {
  id: string; kind: 'order_payment' | 'subscription' | 'credits_topup'; account_id: string | null; session_id: string | null
  amount: number; customer: string | null; subscription: string | null; shop_id: string | null; user_id: string
  plan_id: string | null; price_id: string | null; state: string
}

export const BINDING_COLUMNS = 'id,kind,account_id,session_id,amount,customer,subscription,shop_id,user_id,plan_id,price_id,state'

export type PaidCoverage = { invoice: string; created: number; plan: PaidPlanId; until: number; amount: number }

function linePrice(line: Stripe.InvoiceLineItem) {
  const price = line.pricing?.price_details?.price
  return typeof price === 'string' ? price : (price as { id?: string } | undefined)?.id ?? null
}

// What a paid invoice pays for. null = it pays for no plan of ours (e.g. a zero invoice).
export function paidCoverage(env: NodeJS.ProcessEnv, invoice: Stripe.Invoice, customer: string, subscription: string, live: boolean): PaidCoverage | null {
  check(invoice.livemode === live && invoice.status === 'paid' && objectId(invoice.customer) === customer && invoice.currency === 'eur' &&
    invoice.amount_remaining === 0 && invoice.amount_paid === invoice.total && !invoice.lines.has_more &&
    objectId(invoice.parent?.subscription_details?.subscription) === subscription, 503)
  let best: { plan: PaidPlanId; until: number } | null = null
  for (const line of invoice.lines.data) {
    if (line.amount <= 0) continue
    const plan = planForPrice(env, linePrice(line))
    if (!plan) continue
    check(line.currency === 'eur' && line.amount <= catalogAmount(plan) && line.period.end > line.period.start, 503)
    if (!best || line.period.end > best.until) best = { plan, until: line.period.end }
  }
  if (!best || !invoice.id) return null
  return { invoice: invoice.id, created: invoice.created, plan: best.plan, until: best.until, amount: invoice.amount_paid }
}

function itemPlan(env: NodeJS.ProcessEnv, item: { price: Stripe.Price | string } | undefined) {
  const price = item ? (typeof item.price === 'string' ? item.price : item.price.id) : null
  return planForPrice(env, price)
}

// Validates the subscription against its binding and turns it into the data apply_subscription_state() stores.
export function subscriptionState(env: NodeJS.ProcessEnv, b: SubscriptionBinding, sub: Stripe.Subscription, paid: PaidCoverage | null,
  schedule: Stripe.SubscriptionSchedule | null, live: boolean, observedMs: number) {
  check(b.kind === 'subscription' && b.customer && sub.livemode === live && sub.metadata.printingbg_ref === b.id &&
    objectId(sub.customer) === b.customer && (!b.subscription || b.subscription === sub.id) && sub.currency === 'eur' &&
    sub.items.data.length === 1 && !sub.items.has_more && sub.collection_method === 'charge_automatically', 503)
  const item = sub.items.data[0]
  const pricePlan = planForPrice(env, item.price.id)
  check(pricePlan && item.quantity === 1 && item.price.livemode === live && item.price.currency === 'eur' &&
    item.price.unit_amount === catalogAmount(pricePlan) && item.price.recurring?.interval === 'month' &&
    item.price.recurring.interval_count === 1, 503)
  const pending = sub.pending_update
  const pendingPlan = pending ? itemPlan(env, pending.subscription_items?.[0] as { price: Stripe.Price | string } | undefined) : null
  if (pending) check(pendingPlan, 503)
  let scheduledPlan: PaidPlanId | null = null
  let scheduledAt: number | null = null
  if (schedule) {
    check(schedule.livemode === live && objectId(schedule.subscription) === sub.id && objectId(schedule.customer) === b.customer, 503)
    if (['active', 'not_started'].includes(schedule.status)) {
      const next = schedule.phases.find(p => p.start_date >= item.current_period_end)
      if (next) {
        scheduledPlan = itemPlan(env, next.items[0] as unknown as { price: Stripe.Price | string })
        check(scheduledPlan && next.items.length === 1, 503)
        scheduledAt = next.start_date
      }
    }
  }
  const invoice = sub.latest_invoice
  return {
    subscription: sub.id, customer: b.customer, status: sub.status, item: item.id, price: item.price.id, price_plan: pricePlan,
    period_start: item.current_period_start, period_end: item.current_period_end,
    cancel_at_period_end: sub.cancel_at_period_end, cancel_at: sub.cancel_at, canceled_at: sub.canceled_at, ended_at: sub.ended_at,
    pending_plan: pendingPlan, pending_expires_at: pending?.expires_at ?? null,
    schedule: schedule && scheduledPlan ? schedule.id : null, scheduled_plan: scheduledPlan, scheduled_at: scheduledAt,
    latest_invoice: objectId(invoice) ?? null, latest_invoice_status: invoice && typeof invoice !== 'string' ? invoice.status : null,
    paid, observed_ms: observedMs,
  }
}

export async function bindingById(ctx: Pick<BillingContext, 'admin'>, ref?: string | null) {
  if (!ref || !/^[0-9a-f-]{36}$/i.test(ref)) return null
  const { data } = await ctx.admin.from('billing_checkouts').select(BINDING_COLUMNS).eq('id', ref).maybeSingle().throwOnError()
  return (data as SubscriptionBinding | null) ?? null
}

// Re-reads the subscription, its last paid invoice and its schedule from Stripe and applies the result. Idempotent (keyed by eventId).
// What the stored row would look like after applying `data`; used by the reconciler to skip a write (and an event row) when Stripe has
// nothing new. Rights are compared only when a paid invoice was found: a missing paid invoice never lowers anything (apply is forward only).
export function sameAsStored(row: Record<string, unknown> | null, data: ReturnType<typeof subscriptionState>) {
  if (!row) return false
  const secs = (v: unknown) => (v ? Math.floor(new Date(String(v)).getTime() / 1000) : null)
  const same = (a: unknown, b: unknown) => (a ?? null) === (b ?? null)
  return same(row.subscription, data.subscription) && same(row.status, data.status) && same(row.price_plan_id, data.price_plan) &&
    same(row.price_id, data.price) && same(secs(row.current_period_end), data.period_end) && same(secs(row.current_period_start), data.period_start) &&
    same(row.cancel_at_period_end, data.cancel_at_period_end) && same(secs(row.cancel_at), data.cancel_at) && same(secs(row.ended_at), data.ended_at) &&
    same(row.pending_plan_id, data.pending_plan) && same(secs(row.pending_expires_at), data.pending_expires_at) &&
    same(row.schedule_id, data.schedule) && same(row.scheduled_plan_id, data.scheduled_plan) && same(secs(row.scheduled_at), data.scheduled_at) &&
    same(row.latest_invoice, data.latest_invoice) && same(row.latest_invoice_status, data.latest_invoice_status) &&
    (!data.paid || (same(row.paid_invoice, data.paid.invoice) && same(row.plan_id, data.paid.plan) && same(secs(row.paid_until), data.paid.until)))
}

export async function syncSubscription(ctx: BillingContext, b: SubscriptionBinding, subId: string,
  meta: { eventId: string; type: string; created: number }, options: { skipIfUnchanged?: boolean } = {}) {
  check(b.kind === 'subscription' && !b.account_id && b.customer, 503)
  const { stripe, live } = ctx
  const observedMs = Date.now()
  const sub = await stripe.subscriptions.retrieve(subId, { expand: ['latest_invoice', 'schedule'] })
  const paidInvoices = await stripe.invoices.list({ subscription: subId, status: 'paid', limit: 5 })
  // the invoice that pays for the latest period end; for the same end the newer one, and at the same second the higher plan (an upgrade)
  let paid: PaidCoverage | null = null
  for (const inv of paidInvoices.data) {
    const c = paidCoverage(process.env, inv, b.customer!, subId, Boolean(live))
    if (c && (!paid || c.until > paid.until || (c.until === paid.until && (c.created > paid.created ||
      (c.created === paid.created && PLAN_RANK[c.plan] > PLAN_RANK[paid.plan]))))) paid = c
  }
  const schedule = sub.schedule && typeof sub.schedule !== 'string' ? sub.schedule : sub.schedule ? await stripe.subscriptionSchedules.retrieve(sub.schedule) : null
  const data = subscriptionState(process.env, b, sub, paid, schedule, Boolean(live), observedMs)
  if (options.skipIfUnchanged) {
    const { data: row } = await ctx.admin.from('billing_subscriptions').select('*').eq('checkout_id', b.id).maybeSingle().throwOnError()
    if (sameAsStored(row, data)) return { duplicate: false, skipped: true as const, hidden: 0, reactivated: 0, state: data }
  }
  const { data: result } = await ctx.admin.rpc('apply_subscription_state', {
    p_account: ctx.platform, p_event: meta.eventId, p_type: meta.type, p_created: meta.created, p_ref: b.id, p_data: data,
  }).throwOnError()
  const r = (result ?? {}) as { hidden?: number; reactivated?: number; duplicate?: boolean }
  if ((r.hidden ?? 0) > 0 || (r.reactivated ?? 0) > 0) syncPublicListings()
  return { ...r, state: data }
}
