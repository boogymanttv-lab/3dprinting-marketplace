import { productionBilling } from '@/lib/billing/legacy'
import { legacyBuyer, legacyConnect, sellerRail } from '@/lib/billing/legacy-actions'
import { createAdminClient } from '@/lib/supabase/admin'
import { authenticated, billingResponse } from '@/lib/stripe'
import { refreshAccount } from '@/lib/billing/connect'
import { check } from '@/lib/billing/policy'

export async function POST() {
  return billingResponse(async () => {
    if (productionBilling()) {
      const user = await legacyBuyer()
      const { data: shop } = await createAdminClient().from('shops').select('id')
        .eq('owner_id', user.id).maybeSingle().throwOnError()
      if (await sellerRail('CONNECT', shop?.id ?? null) === 'legacy') return legacyConnect('dashboard')
    }
    const context = await authenticated()
    const { data: shop } = await context.admin.from('shops').select(context.live ? 'id,stripe_connect_account_id:stripe_live_connect_account_id' : 'id,stripe_connect_account_id')
      .eq('owner_id', context.user.id).eq('is_active', true).maybeSingle().throwOnError()
    check(shop?.stripe_connect_account_id, 403)
    await refreshAccount(context, shop.id, shop.stripe_connect_account_id, { requireFullDashboard: true })
    // Full dashboard users sign in themselves. Login links are for Express.
    return { url: 'https://dashboard.stripe.com/test/dashboard' }
  })
}
