import { NextResponse } from 'next/server'
import { authenticated, billingResponse } from '@/lib/stripe'
import { createOnboardingLink, createSeller, refreshAccount } from '@/lib/billing/connect'
import { check } from '@/lib/billing/policy'

export async function POST() {
  return billingResponse(async () => {
    const context = await authenticated()
    const { user, admin, stripe, base } = context
    const { data: shop } = await admin.from('shops').select('id,stripe_connect_account_id')
      .eq('owner_id', user.id).eq('is_active', true).maybeSingle().throwOnError()
    check(shop, 403)
    let id = shop.stripe_connect_account_id
    if (!id) {
      check(user.email, 400, 'Необходим е имейл за Stripe onboarding.')
      id = await createSeller(stripe, shop.id, user.email)
      await admin.from('shops').update({ stripe_connect_account_id: id })
        .eq('id', shop.id).is('stripe_connect_account_id', null).select('id').single().throwOnError()
    }
    await refreshAccount(context, shop.id, id, { requireFullDashboard: true })
    return { url: await createOnboardingLink(stripe, id, base) }
  })
}

export async function GET(request: Request) {
  const response = await POST()
  const data = await response.json()
  return NextResponse.redirect(data.url || new URL('/dashboard/settings?connect_error=1', request.url))
}
