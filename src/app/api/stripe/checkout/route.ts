import { productionBilling } from '@/lib/billing/legacy'
import { legacyBuyer, legacySubscription, sellerRail } from '@/lib/billing/legacy-actions'
import { authenticated, billingResponse } from '@/lib/stripe'
import { checkout } from '@/lib/billing/checkout'
import { cents, check, livePilotAllows, priceMatches, stripeEnv } from '@/lib/billing/policy'

export async function POST(request: Request) {
  return billingResponse(async () => {
    if (productionBilling()) {
      await legacyBuyer()
      const body = await request.clone().json().catch(() => null)
      const shopId = typeof body?.shopId === 'string' ? body.shopId : null
      if (await sellerRail('SUBSCRIPTIONS', shopId) === 'legacy') return legacySubscription(body)
    }
    const context = await authenticated()
    const { admin, user, stripe, live } = context
    const body = await request.json().catch(() => null)
    check(body?.interval === 'monthly' && ['pro', 'business'].includes(body.planId))
    const { planId, shopId, shopDraft } = body
    const { data: shop } = await admin.from('shops')
      .select('*').eq('owner_id', user.id).maybeSingle().throwOnError()
    check(shop ? shop.id === shopId && shop.is_active && !shopDraft : !shopId && shopDraft, 403)
    if (live) {
      check(shop && livePilotAllows(process.env, 'SUBSCRIPTIONS', shop.id), 403)
      check(!shop.stripe_subscription_id, 409, 'Първо сверете съществуващия абонамент.')
    }
    const subscriptionId = live ? shop?.stripe_live_subscription_id : shop?.stripe_subscription_id
    const customerId = live ? shop?.stripe_live_customer_id : shop?.stripe_customer_id
    check(!subscriptionId, 409, 'Вече има абонамент.')
    const payload: Record<string, string> = {}
    if (!shop) {
      for (const field of ['name', 'slug', 'description', 'city', 'phone', 'company_name', 'eik', 'vat_number', 'company_address']) {
        const value = shopDraft[field] ?? ''
        check(typeof value === 'string' && value.length <= 3000)
        payload[field] = value.trim()
      }
      check(payload.name && /^[a-z0-9_-]{1,150}$/.test(payload.slug))
    }
    const pro = stripeEnv(process.env, 'PRO_PRICE')
    const business = stripeEnv(process.env, 'BUSINESS_PRICE')
    const priceId = planId === 'pro' ? pro : business
    check(priceId && /^price_[a-zA-Z0-9]+$/.test(priceId) && pro !== business, 503)
    const amount = live
      ? (await admin.from('billing_live_offers').select('amount').eq('id', planId).eq('approved', true).single().throwOnError()).data?.amount
      : cents((await admin.from('plans').select('price_monthly').eq('id', planId).single().throwOnError()).data?.price_monthly)
    check(Number.isSafeInteger(amount) && amount > 0, 503)
    const price = await stripe.prices.retrieve(priceId, { expand: ['product'] })
    check(priceMatches(price, priceId, amount, live) && typeof price.product === 'object' &&
      !price.product.deleted && price.product.active && price.product.livemode === live &&
      price.product.name === '3DPrintingBG ' + (planId === 'pro' ? 'Pro' : 'Business'), 503)

    const { data: previous } = await admin.from('billing_checkouts').select('customer')
      .eq('user_id', user.id).eq('kind', 'subscription').order('created_at', { ascending: false })
      .limit(1).maybeSingle().throwOnError()
    check(!customerId || customerId === previous?.customer, 409)
    const customer = previous ? await stripe.customers.retrieve(previous.customer) :
      await stripe.customers.create({ metadata: { printingbg_user: user.id } }, { idempotencyKey: 'buyer-' + user.id })
    check(!customer.deleted && customer.livemode === live && customer.metadata.printingbg_user === user.id, 403)
    const current = await stripe.subscriptions.list({ customer: customer.id, status: 'all', limit: 100 })
    check(!current.has_more && current.data.every(s => ['canceled', 'incomplete_expired'].includes(s.status)), 409)
    return checkout(context, {
      kind: 'subscription', plan_id: planId, price_id: priceId, amount, payload,
      shop_id: shop?.id ?? null, customer: customer.id,
    })
  })
}
