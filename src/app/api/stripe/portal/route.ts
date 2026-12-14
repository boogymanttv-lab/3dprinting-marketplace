import { authenticated, billingResponse } from '@/lib/stripe'
import { check, stripeEnv } from '@/lib/billing/policy'

export async function POST() {
  return billingResponse(async () => {
    const { user, admin, stripe, base, live } = await authenticated()
    const { data: shop } = await admin.from('shops').select(live ? 'id,stripe_customer_id:stripe_live_customer_id,stripe_subscription_id:stripe_live_subscription_id' : 'id,stripe_customer_id,stripe_subscription_id')
      .eq('owner_id', user.id).maybeSingle().throwOnError()
    check(shop?.stripe_customer_id && shop.stripe_subscription_id, 403)
    const { data: binding } = await admin.from('billing_checkouts').select('id')
      .eq('user_id', user.id).eq('shop_id', shop.id).eq('customer', shop.stripe_customer_id)
      .eq('subscription', shop.stripe_subscription_id).eq('kind', 'subscription').maybeSingle().throwOnError()
    check(binding, 403)
    const customer = await stripe.customers.retrieve(shop.stripe_customer_id)
    check(!customer.deleted && customer.livemode === live && customer.metadata.printingbg_user === user.id, 403)
    const configuration = stripeEnv(process.env, 'PORTAL')
    check(configuration, 503)
    const config = await stripe.billingPortal.configurations.retrieve(configuration)
    check(config.livemode === live && config.active && config.features.subscription_cancel.enabled &&
      config.features.subscription_cancel.mode === 'at_period_end' && !config.features.subscription_update.enabled, 503)
    const session = await stripe.billingPortal.sessions.create({
      customer: customer.id, configuration, return_url: `${base}/dashboard/settings`,
    })
    check(session.livemode === live && session.configuration === configuration, 503)
    return { url: session.url }
  })
}
