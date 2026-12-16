import { authenticated, billingResponse } from '@/lib/stripe'
import { refreshAccount } from '@/lib/billing/connect'
import { check } from '@/lib/billing/policy'
import { assertConnectOpen } from '@/lib/billing/connect-status'

export async function POST() {
  return billingResponse(async () => {
    const context = await authenticated()
    const { data: shop } = await context.admin.from('shops').select(context.live ? 'id,stripe_connect_account_id:stripe_live_connect_account_id' : 'id,stripe_connect_account_id')
      .eq('owner_id', context.user.id).eq('is_active', true).maybeSingle().throwOnError()
    check(shop?.stripe_connect_account_id, 403)
    assertConnectOpen(process.env, shop.id)
    await refreshAccount(context, shop.id, shop.stripe_connect_account_id, { requireFullDashboard: true })
    // Full dashboard users sign in themselves. Login links are for Express.
    return { url: context.live ? 'https://dashboard.stripe.com/dashboard' : 'https://dashboard.stripe.com/test/dashboard' }
  })
}
