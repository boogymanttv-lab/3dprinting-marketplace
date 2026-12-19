import type { SupabaseClient, User } from '@supabase/supabase-js'
import { REFERRAL_CODE } from '@/lib/referrals'
import { hasAnalyticsConsent } from '@/lib/analytics'

// Only an explicitly opted-in signup supplies metadata. The existing RPC checks
// the verified identity, age, enabled code, self-referrals and uniqueness.
export async function claimPendingReferral(client: SupabaseClient, user: User | null, allowLegacySession = false) {
  if (!user?.email_confirmed_at) return false
  let code: string | null = null
  if (allowLegacySession) try { code = sessionStorage.getItem('printingbg:pending-referral') } catch { /* unavailable */ }
  if (!code && user.user_metadata?.referral_opt_in === true && typeof user.user_metadata?.referral_code === 'string') {
    code = user.user_metadata.referral_code
  }
  if (!code || !REFERRAL_CODE.test(code)) return false
  try {
    let token: string | null = null
    try { if (hasAnalyticsConsent()) token = sessionStorage.getItem('referral-visit:' + code) } catch { /* unavailable */ }
    const validToken = token && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(token)
    let result = validToken
      ? await client.rpc('growth_claim_referral_with_visit', { p_code: code, p_token: token })
      : await client.rpc('growth_claim_referral', { p_code: code })
    if (result.error && validToken) {
      // Attribution must still work while the optional reporting migration is unavailable.
      result = await client.rpc('growth_claim_referral', { p_code: code })
    }
    if (result.error) return false
    try { sessionStorage.removeItem('printingbg:pending-referral') } catch { /* unavailable */ }
    if (user.user_metadata?.referral_opt_in === true) {
      await client.auth.updateUser({ data: { referral_code: null, referral_opt_in: null } })
    }
    return result.data === true
  } catch { return false }
}
