import { billing } from '../stripe'
import { BINDING_COLUMNS, syncSubscription, type SubscriptionBinding } from './subscription-state'
import { drainPlanNotifications, type PlanTransport } from '../plans/notifications'
import { syncPublicListings } from '../cache-sync'

// Mission 005H scheduler. Three independent tasks, each idempotent and cheap, so they fit the free plans (one call a day each is enough;
// delivery also runs right after every webhook, see deliverSoon):
//   reconcile : re-reads from Stripe the subscriptions not seen for a day (a lost or late webhook, a crash between Stripe and the database)
//   limits    : the daily cycle (limit after a paid term lapsed without a final event, reminders before a downgrade or the end)
//   notify    : sends the due notifications (Resend in Live only with PRINTINGBG_PLAN_NOTIFICATIONS=true; a recording transport in Sandbox)

// Sandbox never sends e-mail: the message is "delivered" to nothing and the row is stored as a test delivery.
export const sandboxTransport: PlanTransport = async () => {}

function canDeliver() {
  if (process.env.STRIPE_MODE === 'sandbox') return true
  return process.env.STRIPE_MODE === 'live' && process.env.PRINTINGBG_PLAN_NOTIFICATIONS === 'true'
}

export async function deliverNotifications(limit = 10) {
  if (!canDeliver()) return null
  const ctx = await billing()
  return drainPlanNotifications(ctx.admin, { limit, ...(process.env.STRIPE_MODE === 'sandbox' ? { transport: sandboxTransport } : {}) })
}

export async function reconcileSubscriptions(limit = 25) {
  const ctx = await billing()
  const since = new Date(Date.now() - 20 * 3600 * 1000).toISOString()
  const { data } = await ctx.admin.from('billing_subscriptions').select('checkout_id,subscription,status,ended_at')
    .lt('updated_at', since).or('status.not.in.(canceled,incomplete_expired),ended_at.gt.' + new Date(Date.now() - 7 * 86400 * 1000).toISOString())
    .order('updated_at', { ascending: true }).limit(limit).throwOnError()
  const report = { checked: 0, changed: 0, failed: 0 }
  const stamp = new Date().toISOString().slice(0, 13)
  for (const row of data ?? []) {
    report.checked++
    try {
      const { data: b } = await ctx.admin.from('billing_checkouts').select(BINDING_COLUMNS).eq('id', row.checkout_id).single().throwOnError()
      const r = await syncSubscription(ctx, b as SubscriptionBinding, row.subscription,
        { eventId: `reconcile:${row.subscription}:${stamp}`, type: 'reconcile', created: Math.floor(Date.now() / 1000) })
      if (!r.duplicate && (r.state.status !== row.status)) report.changed++
    } catch (error) {
      report.failed++
      console.error('[billing/reconcile]', row.subscription, error instanceof Error ? error.message.slice(0, 120) : 'failed')
    }
  }
  return report
}

export async function lifecycleCycle() {
  const ctx = await billing()
  const { data } = await ctx.admin.rpc('billing_lifecycle_cycle').throwOnError()
  const r = (data ?? {}) as { hidden?: number; reminders?: number }
  if ((r.hidden ?? 0) > 0) syncPublicListings()
  return r
}
