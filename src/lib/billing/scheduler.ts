import Stripe from 'stripe'
import type { SupabaseClient } from '@supabase/supabase-js'
import { billing, billingDb } from '../stripe'
import { check, objectId } from './policy'
import { BINDING_COLUMNS, syncSubscription, type SubscriptionBinding } from './subscription-state'
import { drainPlanNotifications, type PlanTransport } from '../plans/notifications'
import { syncPublicListings } from '../cache-sync'
import { applyAvailablePlanNotices } from '../plans/notice-release'

// Mission 005H/005I-C scheduler. Independent tasks, each idempotent, bounded and cheap when there is nothing to do:
//   reconcile : state-aware re-reads from Stripe (risky subscriptions every 15 min, healthy ones every 6 h), then recovery of a Checkout whose
//               webhook never arrived. Rows are claimed with a lease, oldest-due first (no starvation); Stripe is contacted ONLY when something
//               was claimed, so an empty queue costs one database call.
//   limits    : the daily/15-minute cycle in the database (limit after a paid term lapsed without a final event, reminders). No Stripe calls.
//   notify    : sends the due notifications (Resend in Live only with PRINTINGBG_PLAN_NOTIFICATIONS=true; a recording transport in Sandbox).
// apply_subscription_state() stays the ONLY writer of subscription state and entitlements; nothing here charges, refunds, pays out or transfers.

export const sandboxTransport: PlanTransport = async () => {}

function canDeliver() {
  if (process.env.STRIPE_MODE === 'sandbox') return true
  return process.env.STRIPE_MODE === 'live' && process.env.PRINTINGBG_PLAN_NOTIFICATIONS === 'true'
}

// Run log (best effort: a missing or failing log must never break the task or hide its error).
export async function recordRun(admin: SupabaseClient, task: string, phase: 'start' | 'ok' | 'fail', stats?: object, error?: unknown) {
  try {
    await admin.rpc('billing_cron_record', { p_task: task, p_phase: phase, p_stats: stats ?? {},
      p_error: error instanceof Error ? error.message.slice(0, 150) : error ? String(error).slice(0, 150) : null })
  } catch { /* ignore */ }
}

export async function tracked<T extends object>(task: string, work: (admin: SupabaseClient) => Promise<T>): Promise<T> {
  const { admin } = await billingDb()
  await recordRun(admin, task, 'start')
  try {
    const result = await work(admin)
    await recordRun(admin, task, 'ok', result)
    return result
  } catch (error) {
    await recordRun(admin, task, 'fail', undefined, error)
    throw error
  }
}

export async function deliverNotifications(limit = 20) {
  if (!canDeliver()) return null
  return tracked('notify', async admin => {
    await admin.rpc('billing_email_sweep').then(() => undefined, () => undefined)
    return drainPlanNotifications(admin, { limit, ...(process.env.STRIPE_MODE === 'sandbox' ? { transport: sandboxTransport } : {}) })
  })
}

// Stripe told us to slow down or is unavailable: remember for how long, and stop touching Stripe in this run.
type Throttle = { retryAfter: number }
function throttle(error: unknown): Throttle | null {
  if (!(error instanceof Stripe.errors.StripeError)) return null
  const retry = Number(error.headers?.['retry-after'])
  const delay = Number.isFinite(retry) && retry > 0 ? Math.min(retry, 3600) : 120
  if (error instanceof Stripe.errors.StripeRateLimitError || error.statusCode === 429) return { retryAfter: delay }
  if (error instanceof Stripe.errors.StripeConnectionError || error instanceof Stripe.errors.StripeAPIError || (error.statusCode ?? 0) >= 500) return { retryAfter: Math.max(delay, 60) }
  return null
}

type Claimed = { checkout_id: string; subscription: string; status: string; lease: string; failures: number }

export async function reconcileSubscriptions(limit = 10, now = new Date()) {
  const { admin } = await billingDb()
  return runReconcile(admin, limit, now)
}

async function runReconcile(admin: SupabaseClient, limit: number, now: Date) {
  const report = { claimed: 0, checked: 0, changed: 0, unchanged: 0, failed: 0, released: 0, throttled: false, recovered: 0, recoveryChecked: 0 }
  const { data } = await admin.rpc('billing_reconcile_claim', { p_limit: limit, p_now: now.toISOString() }).throwOnError()
  const rows = (data ?? []) as Claimed[]
  const { data: recovery } = await admin.rpc('billing_recovery_claim', { p_limit: 3, p_now: now.toISOString() }).throwOnError()
  const pending = (recovery ?? []) as { id: string; session_id: string; attempts: number }[]
  report.claimed = rows.length
  if (!rows.length && !pending.length) return report // fast exit: no Stripe request at all

  const ctx = await billing()
  let wait: Throttle | null = null
  for (const row of rows) {
    if (wait) { // Stripe asked us to slow down: hand the rest back untouched, count no failure
      await admin.rpc('billing_reconcile_release', { p_checkout: row.checkout_id, p_lease: row.lease, p_until: new Date(now.getTime() + wait.retryAfter * 1000).toISOString() })
      report.released++
      continue
    }
    report.checked++
    try {
      const { data: b } = await admin.from('billing_checkouts').select(BINDING_COLUMNS).eq('id', row.checkout_id).single().throwOnError()
      // a unique key per observation: the same key is never reused with another payload
      const r = await syncSubscription(ctx, b as SubscriptionBinding, row.subscription,
        { eventId: `reconcile:${row.subscription}:${Date.now()}`, type: 'reconcile', created: Math.floor(Date.now() / 1000) }, { skipIfUnchanged: true })
      if ('skipped' in r && r.skipped) report.unchanged++; else report.changed++
      await admin.rpc('billing_reconcile_finish', { p_checkout: row.checkout_id, p_lease: row.lease, p_ok: true })
    } catch (error) {
      const slow = throttle(error)
      if (slow) wait = slow
      report.failed++
      console.error('[billing/reconcile]', row.subscription, error instanceof Error ? error.message.slice(0, 120) : 'failed')
      await admin.rpc('billing_reconcile_finish', { p_checkout: row.checkout_id, p_lease: row.lease, p_ok: false,
        p_error: error instanceof Error ? error.message.slice(0, 100) : 'failed', p_retry_after_seconds: slow?.retryAfter ?? null })
    }
  }
  report.throttled = Boolean(wait)
  for (const item of pending) {
    if (wait) { await admin.rpc('billing_recovery_finish', { p_checkout: item.id, p_done: false, p_retry_after_seconds: wait.retryAfter }); continue }
    report.recoveryChecked++
    try {
      const done = await recoverCheckout(ctx, item.id)
      if (done === 'synced') report.recovered++
      await admin.rpc('billing_recovery_finish', { p_checkout: item.id, p_done: done !== 'open' })
    } catch (error) {
      const slow = throttle(error)
      if (slow) wait = slow
      console.error('[billing/recover]', item.id, error instanceof Error ? error.message.slice(0, 120) : 'failed')
      await admin.rpc('billing_recovery_finish', { p_checkout: item.id, p_done: false, p_retry_after_seconds: slow?.retryAfter ?? null })
    }
  }
  report.throttled = Boolean(wait)
  return report
}

// A subscription Checkout that is still "pending" locally although the customer may have paid (the webhook was lost). The session only proves
// which subscription belongs to the checkout; rights are then rebuilt from the PAID invoice by the normal path, so an unpaid or open session
// grants nothing. 'open' = nothing to do yet.
export async function recoverCheckout(ctx: Awaited<ReturnType<typeof billing>>, id: string): Promise<'synced' | 'expired' | 'open'> {
  const { data } = await ctx.admin.from('billing_checkouts').select(BINDING_COLUMNS).eq('id', id).single().throwOnError()
  const b = data as SubscriptionBinding
  check(b.kind === 'subscription' && b.session_id && b.state === 'pending', 503)
  const session = await ctx.stripe.checkout.sessions.retrieve(b.session_id!)
  check(session.livemode === Boolean(ctx.live) && session.id === b.session_id && session.metadata?.printingbg_ref === b.id &&
    session.mode === 'subscription' && objectId(session.customer) === b.customer, 503)
  const subId = objectId(session.subscription)
  if (session.status === 'complete' && subId) {
    await syncSubscription(ctx, b, subId, { eventId: `recover:${b.id}:${Date.now()}`, type: 'checkout.session.completed', created: Math.floor(Date.now() / 1000) })
    return 'synced'
  }
  if (session.status === 'expired') {
    await ctx.admin.rpc('apply_billing_event', { p_account: ctx.platform, p_event: `recover:${b.id}:expired`, p_type: 'checkout.session.expired',
      p_created: Math.floor(Date.now() / 1000), p_ref: b.id, p_data: { action: 'expired', amount: b.amount, currency: 'eur', session: b.session_id } }).throwOnError()
    return 'expired'
  }
  return 'open'
}

export async function runReconciliation() {
  return tracked('reconcile', admin => runReconcile(admin, 10, new Date()))
}

export async function lifecycleCycle() {
  return tracked('limits', async admin => {
    const { data } = await admin.rpc('billing_lifecycle_cycle').throwOnError()
    const r = (data ?? {}) as { hidden?: number; reminders?: number }
    if ((r.hidden ?? 0) > 0) syncPublicListings()
    if (process.env.PRINTINGBG_PLAN_TRANSITION === 'true') {
      const reminders = (await admin.rpc('plan_notifications_schedule').throwOnError()).data as number
      const applied = await applyAvailablePlanNotices(admin)
      if ((applied?.hidden ?? 0) > 0) syncPublicListings()
      return { ...r, transitionReminders: reminders, transitionHidden: applied?.hidden ?? 0 }
    }
    return r
  })
}