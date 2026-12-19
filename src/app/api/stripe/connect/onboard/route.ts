import { NextResponse } from 'next/server'
import { authenticated, billingResponse } from '@/lib/stripe'
import { createOnboardingLink, createSeller, refreshAccount } from '@/lib/billing/connect'
import { shopStripeField, check } from '@/lib/billing/policy'
import { assertConnectOpen } from '@/lib/billing/connect-status'
import { ruleEnabled } from '@/lib/foundation/rules'

export async function POST(request: Request) {
  const setup = new URL(request.url).searchParams.get('setup') === '1'
  return billingResponse(async () => {
    const context = await authenticated()
    const { user, admin, stripe, base } = context
    const { data: shop } = await admin.from('shops').select(context.live ? 'id,stripe_connect_account_id:stripe_live_connect_account_id' : 'id,stripe_connect_account_id')
      .eq('owner_id', user.id).eq('is_active', true).maybeSingle().throwOnError()
    check(shop, 403)
    assertConnectOpen(process.env, shop.id)
    let id = shop.stripe_connect_account_id
    if (!id) {
      check(user.email, 400, 'Необходим е имейл за Stripe onboarding.')
      // U5: with the (unconfirmed) type form on, onboarding starts only after the seller declared a type, and Stripe is told the matching entity type.
      // Without the rule nothing changes. The type is the seller's own declaration; it is never inferred.
      let entity: 'individual' | 'company' | undefined
      if (await ruleEnabled('seller_type_form')) {
        const { data: sp } = await admin.from('seller_profiles').select('seller_type').eq('shop_id', shop.id).maybeSingle()
        check(sp?.seller_type && sp.seller_type !== 'unset', 409, 'Избери тип на производител, преди да свържеш Stripe.')
        entity = sp.seller_type === 'trader_company' ? 'company' : 'individual'
      }
      id = await createSeller(stripe, shop.id, user.email, context.live, entity)
      await admin.from('shops').update({ [shopStripeField(context.live, 'connect_account_id')]: id })
        .eq('id', shop.id).is(shopStripeField(context.live, 'connect_account_id'), null).select('id').single().throwOnError()
    }
    await refreshAccount(context, shop.id, id, { requireFullDashboard: true })
    return { url: await createOnboardingLink(stripe, id, base, context.live, setup) }
  })
}

export async function GET(request: Request) {
  const response = await POST(request)
  const data = await response.json()
  return NextResponse.redirect(data.url || new URL('/dashboard/settings?connect_error=1', request.url))
}
