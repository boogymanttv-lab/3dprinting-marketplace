import type { SupabaseClient } from '@supabase/supabase-js'
import { ruleEnabled } from './rules'

// U5: who may be paid by card. Charging still requires Stripe's own capabilities (charges and payouts enabled, checked live against the account).
// The legal part (declared type, confirmed status) applies ONLY while the unconfirmed rule `card_requires_confirmed_seller` is ON, and a "type review" flag
// (Stripe's entity type differs from the declared type) is raised for a human; nothing here decides anybody's legal status.
export interface EligibilityInput {
  ruleOn: boolean; chargesEnabled: boolean; sellerType: string | null; verification: string | null
  stripeState: string | null; typeReview: boolean
}
export type EligibilityReason = 'connect_not_ready' | 'stripe_closed' | 'seller_type_unset' | 'verification_not_confirmed' | 'stripe_not_enabled' | 'entity_type_review'

export function cardEligibility(i: EligibilityInput): { eligible: boolean; reasons: EligibilityReason[] } {
  const reasons: EligibilityReason[] = []
  if (!i.chargesEnabled) reasons.push('connect_not_ready')
  if (i.stripeState === 'closed') reasons.push('stripe_closed')
  if (i.ruleOn) {
    if (!i.sellerType || i.sellerType === 'unset') reasons.push('seller_type_unset')
    if (i.verification !== 'confirmed') reasons.push('verification_not_confirmed')
    if (i.stripeState !== 'enabled') reasons.push('stripe_not_enabled')
    if (i.typeReview) reasons.push('entity_type_review')
  }
  return { eligible: reasons.length === 0, reasons }
}

/** Reads the shop's facts with the service client. A read failure means NOT eligible (fail closed). */
export async function loadCardEligibility(admin: SupabaseClient, shopId: string, live = false) {
  try {
    const [ruleOn, { data: sp }, { data: shop }] = await Promise.all([
      ruleEnabled('card_requires_confirmed_seller'),
      admin.from('seller_profiles').select('seller_type, verification_status, stripe_state, stripe_type_review').eq('shop_id', shopId).maybeSingle(),
      admin.from('shops').select(live ? 'stripe_live_connect_charges_enabled' : 'stripe_connect_charges_enabled').eq('id', shopId).maybeSingle()])
    // Public card sales require the existing, explicitly enabled seller-confirmation rule.
    if (live && process.env.PRINTINGBG_ENABLE_PUBLIC_CARD === 'true' && !ruleOn)
      return { eligible: false, reasons: ['verification_not_confirmed'] as EligibilityReason[] }
    const charges = (shop as Record<string, unknown> | null)?.[live ? 'stripe_live_connect_charges_enabled' : 'stripe_connect_charges_enabled'] === true
    return cardEligibility({ ruleOn, chargesEnabled: charges, sellerType: sp?.seller_type ?? null, verification: sp?.verification_status ?? null,
      stripeState: sp?.stripe_state ?? null, typeReview: sp?.stripe_type_review === true })
  } catch { return { eligible: false, reasons: ['connect_not_ready'] as EligibilityReason[] } }
}
