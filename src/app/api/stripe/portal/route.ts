import { authenticated, billingResponse } from '@/lib/stripe'
import { check, stripeEnv } from '@/lib/billing/policy'
import { currentSubscription, subscriptionsAllowed } from '@/lib/billing/lifecycle'

// Stripe-hosted Customer Portal: payment method, invoices, cancellation at the end of the period. Plan changes are NOT allowed there
// (the configuration must have subscription_update disabled): upgrades and downgrades go through the app, which applies the business rules.
export async function POST() {
  return billingResponse(async () => {
    const ctx = await authenticated()
    const { user, admin, stripe, base, live } = ctx
    const s = await currentSubscription(ctx)
    let customerId = s?.customer ?? null
    if (!s) {
      // after the subscription ended the seller can still see invoices and remove a card
      const { data: last } = await admin.from('billing_subscriptions').select('customer,shop_id').eq('user_id', user.id)
        .order('created_at', { ascending: false }).limit(1).maybeSingle().throwOnError()
      customerId = last?.customer ?? null
      check(last && subscriptionsAllowed(Boolean(live), last.shop_id), 403)
    } else {
      check(subscriptionsAllowed(Boolean(live), s.shop_id), 403)
    }
    check(customerId, 403)
    const { data: binding } = await admin.from('billing_checkouts').select('id').eq('user_id', user.id).eq('customer', customerId)
      .eq('kind', 'subscription').limit(1).maybeSingle().throwOnError()
    check(binding, 403)
    const customer = await stripe.customers.retrieve(customerId)
    check(!customer.deleted && customer.livemode === Boolean(live) && customer.metadata.printingbg_user === user.id, 403)
    const configuration = stripeEnv(process.env, 'PORTAL')
    check(configuration, 503)
    const config = await stripe.billingPortal.configurations.retrieve(configuration)
    check(config.livemode === Boolean(live) && config.active && config.features.subscription_cancel.enabled &&
      config.features.subscription_cancel.mode === 'at_period_end' && !config.features.subscription_update.enabled, 503)
    const session = await stripe.billingPortal.sessions.create({
      customer: customer.id, configuration, return_url: `${base}/dashboard/subscription?from=portal`,
    })
    check(session.livemode === Boolean(live) && session.configuration === configuration, 503)
    return { url: session.url }
  })
}
