import { NextResponse } from 'next/server'
import { authenticated, billingResponse } from '@/lib/stripe'
import { accountParams, refreshAccount } from '@/lib/billing/connect'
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
      const account = await stripe.accounts.create(accountParams(shop.id), {
        idempotencyKey: `printingbg-onboard-${shop.id}`,
      })
      id = account.id
      await admin.from('shops').update({ stripe_connect_account_id: id })
        .eq('id', shop.id).is('stripe_connect_account_id', null).select('id').single().throwOnError()
    }
    await refreshAccount(context, shop.id, id)
    const link = await stripe.accountLinks.create({
      account: id, type: 'account_onboarding',
      refresh_url: `${base}/api/stripe/connect/onboard`,
      return_url: `${base}/dashboard/settings?connect_return=1`,
    })
    return { url: link.url }
  })
}

export async function GET(request: Request) {
  const response = await POST()
  const data = await response.json()
  return NextResponse.redirect(data.url || new URL('/dashboard/settings?connect_error=1', request.url))
}
