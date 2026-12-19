import 'server-only'
import { createAdminClient } from '../supabase/admin'
import { catalogPlan, PAID_PLAN_IDS } from '../plans/catalog'
import { subscriptionAccess } from './policy'

export async function availableSubscriptionPlans(shopId?: string | null) {
  if (!subscriptionAccess(process.env, shopId)) return []
  if (process.env.STRIPE_MODE === 'sandbox') return [...PAID_PLAN_IDS]
  const { data, error } = await createAdminClient().from('billing_live_offers').select('id,amount').eq('approved', true)
  if (error || !data) return []
  return PAID_PLAN_IDS.filter(id => data.some(offer => offer.id === id && offer.amount === catalogPlan(id)?.priceCents))
}
