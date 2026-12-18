import type { SupabaseClient } from '@supabase/supabase-js'
import { billing } from '../stripe'
import { verifiedPlanPrice } from '../billing/lifecycle'
import { planReleaseEnabled } from './notice-release-policy.mjs'


/** Failed checks leave the existing entitlements intact. No Stripe write is performed here. */
export async function applyAvailablePlanNotices(admin: SupabaseClient): Promise<{ shops: number; hidden: number } | null> {
  if (!planReleaseEnabled(process.env)) return null
  try {
    const ctx = await billing()
    if (!ctx.live) return null
    await Promise.all((['build', 'pro', 'business'] as const).map(plan => verifiedPlanPrice(ctx, plan)))
    const { data } = await admin.rpc('plan_notice_apply_available').throwOnError()
    return data as { shops: number; hidden: number }
  } catch {
    // Stripe, configuration or database failure must never reduce a seller's rights.
    return null
  }
}
