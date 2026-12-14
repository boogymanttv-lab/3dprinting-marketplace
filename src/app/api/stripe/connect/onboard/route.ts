import { productionBilling } from '@/lib/billing/legacy'
import { legacyBuyer, legacyConnect, sellerRail } from '@/lib/billing/legacy-actions'
import { createAdminClient } from '@/lib/supabase/admin'
import { NextResponse } from 'next/server'
import { authenticated, billingResponse } from '@/lib/stripe'
import { createOnboardingLink, createSeller, refreshAccount } from '@/lib/billing/connect'
import { shopStripeField, livePilotAllows, check } from '@/lib/billing/policy'

export async function POST() {
  return billingResponse(async () => {
    if (productionBilling()) {
      const user = await legacyBuyer()
      const { data: shop } = await createAdminClient().from('shops').select('id')
        .eq('owner_id', user.id).maybeSingle().throwOnError()
      if (await sellerRail('CONNECT', shop?.id ?? null) === 'legacy') return legacyConnect('onboard')
    }
    const context = await authenticated()
    const { user, admin, stripe, base } = context
    const { data: shop } = await admin.from('shops').select(context.live ? 'id,stripe_connect_account_id:stripe_live_connect_account_id' : 'id,stripe_connect_account_id')
      .eq('owner_id', user.id).eq('is_active', true).maybeSingle().throwOnError()
    check(shop, 403)
    if (context.live) check(livePilotAllows(process.env, 'CONNECT', shop.id), 403)
    let id = shop.stripe_connect_account_id
    if (!id) {
      check(user.email, 400, 'Необходим е имейл за Stripe onboarding.')
      id = await createSeller(stripe, shop.id, user.email, context.live)
      await admin.from('shops').update({ [shopStripeField(context.live, 'connect_account_id')]: id })
        .eq('id', shop.id).is(shopStripeField(context.live, 'connect_account_id'), null).select('id').single().throwOnError()
    }
    await refreshAccount(context, shop.id, id, { requireFullDashboard: true })
    return { url: await createOnboardingLink(stripe, id, base, context.live) }
  })
}

export async function GET(request: Request) {
  const response = await POST()
  const data = await response.json()
  return NextResponse.redirect(data.url || new URL('/dashboard/settings?connect_error=1', request.url))
}
