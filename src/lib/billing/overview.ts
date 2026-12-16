import { createAdminClient } from '../supabase/admin'
import { createClient } from '../supabase/server'
import { authenticated } from '../stripe'
import { check, livePilotAllows } from './policy'
import { currentSubscription, invoiceHistory, type CurrentSubscription } from './lifecycle'
import { catalogPlan, PAID_PLAN_IDS } from '../plans/catalog'

// Mission 005H: what the seller's subscription page shows. Read from the database (the state the webhook/reconciler stored); Stripe is
// called only for the invoice list, and only where paid actions are enabled (in Production they stay off while the flags are false).
export type SubscriptionOverview = Awaited<ReturnType<typeof subscriptionOverview>>

export function paidActionsEnabled(shopId: string) {
  if (process.env.STRIPE_MODE === 'sandbox') return true
  return livePilotAllows(process.env, 'SUBSCRIPTIONS', shopId)
}

export async function subscriptionOverview() {
  const db = await createClient()
  const { data: { user } } = await db.auth.getUser()
  check(user, 401, 'Необходим е вход.')
  const admin = createAdminClient()
  const { data: shop } = await admin.from('shops').select('id,name,plan_id,billing_live_plan_id,billing_live_plan_until,stripe_live_subscription_id')
    .eq('owner_id', user.id).maybeSingle().throwOnError()
  check(shop, 404, 'Нямаш магазин.')
  const { data: limits } = await db.rpc('my_listing_limits')
  const l = (limits ?? {}) as { current_cap?: number | null; active?: number; hidden_by_limit?: number; phase?: string }
  const sub: CurrentSubscription | null = await currentSubscription({ admin, user } as Parameters<typeof currentSubscription>[0])
  const paid = sub?.plan_id && sub.paid_until && new Date(sub.paid_until) > new Date() ? sub.plan_id : null
  const planId = paid ?? (shop.plan_id === 'free' || !shop.plan_id ? 'free' : null)
  const plan = planId ? catalogPlan(planId) : null
  const enabled = paidActionsEnabled(shop.id)
  let approved: string[] = [...PAID_PLAN_IDS]
  if (process.env.STRIPE_MODE === 'live') {
    const { data } = await admin.from('billing_live_offers').select('id').eq('approved', true)
    approved = (data ?? []).map(o => o.id).filter(id => id !== 'free')
  }
  const { data: open } = sub ? await admin.from('billing_plan_changes').select('id,kind,state,to_plan,effective_at')
    .eq('checkout_id', sub.checkout_id).in('state', ['processing', 'pending_payment', 'scheduled']).order('created_at', { ascending: false })
    .limit(1).maybeSingle() : { data: null }
  let affected = 0
  let keep: { id: string; title: string; active: boolean; chosen: boolean }[] = []
  let scheduledCap: number | null = null
  if (sub?.scheduled_plan_id) {
    const { data: capValue } = await admin.rpc('shop_cap_with_offer', { p_shop: shop.id, p_offer: sub.scheduled_plan_id })
    scheduledCap = (capValue as number | null) ?? null
    const [{ data: rows }, { data: chosen }] = await Promise.all([
      admin.from('listings').select('id,title,is_active,hidden_reason,created_at').eq('shop_id', shop.id).eq('is_request_order', false)
        .is('archived_at', null).or('is_active.eq.true,hidden_reason.eq.plan_limit').order('created_at', { ascending: false }).limit(300),
      admin.from('plan_transition_choices').select('listing_id').eq('shop_id', shop.id),
    ])
    const picked = new Set((chosen ?? []).map(c => c.listing_id as string))
    keep = (rows ?? []).map(r => ({ id: r.id as string, title: r.title as string, active: Boolean(r.is_active), chosen: picked.has(r.id as string) }))
    const activeCount = keep.filter(k => k.active).length
    affected = scheduledCap === null ? 0 : Math.max(0, activeCount - scheduledCap)
  }
  let invoices: Awaited<ReturnType<typeof invoiceHistory>> = []
  let invoicesError = false
  if (enabled && sub) {
    try { invoices = await invoiceHistory(await authenticated(), sub, sub.customer) } catch { invoicesError = true }
  }
  return {
    mode: process.env.STRIPE_MODE === 'live' ? 'live' : 'sandbox',
    actionsEnabled: enabled,
    shop: { id: shop.id, name: shop.name as string },
    plan: plan ? { id: plan.id, name: plan.name, amount: plan.priceCents, maxListings: plan.maxListings } : null,
    legacyPlan: planId ? null : shop.plan_id as string,
    limits: { cap: l.current_cap ?? null, active: l.active ?? 0, hiddenByLimit: l.hidden_by_limit ?? 0 },
    subscription: sub ? {
      status: sub.status, plan: sub.plan_id, paidUntil: sub.paid_until, periodEnd: sub.current_period_end, cancelAtPeriodEnd: sub.cancel_at_period_end,
      pendingPlan: sub.pending_plan_id, pendingExpiresAt: sub.pending_expires_at, scheduledPlan: sub.scheduled_plan_id, scheduledAt: sub.scheduled_at,
      scheduledCap, latestInvoiceStatus: sub.latest_invoice_status,
      nextAmount: catalogPlan(sub.scheduled_plan_id ?? sub.price_plan_id ?? sub.plan_id ?? '')?.priceCents ?? null,
    } : null,
    change: open ? { id: open.id as string, kind: open.kind as string, state: open.state as string, toPlan: open.to_plan as string } : null,
    affected, keep, invoices, invoicesError, approved,
  }
}
