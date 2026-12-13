import { authenticated, billingResponse } from '@/lib/stripe'
import { checkout } from '@/lib/billing/checkout'
import { cents, check, priceMatches } from '@/lib/billing/policy'

export async function POST(request: Request) {
  return billingResponse(async () => {
    const context = await authenticated()
    const { admin, user, stripe } = context
    const body = await request.json().catch(() => null)
    check(body?.interval === 'monthly' && ['pro', 'business'].includes(body.planId))
    const { planId, shopId, shopDraft } = body
    const { data: shop } = await admin.from('shops')
      .select('id,stripe_subscription_id,stripe_customer_id,is_active').eq('owner_id', user.id)
      .maybeSingle().throwOnError()
    check(shop ? shop.id === shopId && shop.is_active && !shopDraft : !shopId && shopDraft, 403)
    check(!shop?.stripe_subscription_id, 409, 'Вече има абонамент.')
    const payload: Record<string, string> = {}
    if (!shop) {
      for (const field of ['name', 'slug', 'description', 'city', 'phone', 'company_name', 'eik', 'vat_number', 'company_address']) {
        const value = shopDraft[field] ?? ''
        check(typeof value === 'string' && value.length <= 3000)
        payload[field] = value.trim()
      }
      check(payload.name && /^[a-z0-9_-]{1,150}$/.test(payload.slug))
    }
    const pro = process.env.PRINTINGBG_SANDBOX_PRO_PRICE
    const business = process.env.PRINTINGBG_SANDBOX_BUSINESS_PRICE
    const priceId = planId === 'pro' ? pro : business
    check(priceId && /^price_[a-zA-Z0-9]+$/.test(priceId) && pro !== business, 503)
    const { data: plan } = await admin.from('plans').select('price_monthly').eq('id', planId).single().throwOnError()
    const amount = cents(plan?.price_monthly)
    const price = await stripe.prices.retrieve(priceId, { expand: ['product'] })
    check(priceMatches(price, priceId, amount) && typeof price.product === 'object' &&
      !price.product.deleted && price.product.active && !price.product.livemode &&
      price.product.name === '3DPrintingBG ' + (planId === 'pro' ? 'Pro' : 'Business'), 503)

    const { data: previous } = await admin.from('billing_checkouts').select('customer')
      .eq('user_id', user.id).eq('kind', 'subscription').order('created_at', { ascending: false })
      .limit(1).maybeSingle().throwOnError()
    check(!shop?.stripe_customer_id || shop.stripe_customer_id === previous?.customer, 409)
    const customer = previous ? await stripe.customers.retrieve(previous.customer) :
      await stripe.customers.create({ metadata: { printingbg_user: user.id } }, { idempotencyKey: 'buyer-' + user.id })
    check(!customer.deleted && !customer.livemode && customer.metadata.printingbg_user === user.id, 403)
    const current = await stripe.subscriptions.list({ customer: customer.id, status: 'all', limit: 100 })
    check(!current.has_more && current.data.every(s => ['canceled', 'incomplete_expired'].includes(s.status)), 409)
    return checkout(context, {
      kind: 'subscription', plan_id: planId, price_id: priceId, amount, payload,
      shop_id: shop?.id ?? null, customer: customer.id,
    })
  })
}
