import { authenticated, billingResponse } from '@/lib/stripe'
import { checkout } from '@/lib/billing/checkout'
import { BINDING_COLUMNS, syncSubscription, type SubscriptionBinding } from '@/lib/billing/subscription-state'
import { check, subscriptionAccess, priceMatches, stripeEnv, objectId } from '@/lib/billing/policy'
import { catalogPlan, isPaidPlanId } from '@/lib/plans/catalog'

export async function POST(request: Request) {
  return billingResponse(async () => {
    const context = await authenticated()
    const { admin, user, stripe, live } = context
    const body = await request.json().catch(() => null)
    check(body?.interval === 'monthly' && isPaidPlanId(body.planId))
    const { planId, shopId, shopDraft } = body
    const plan = catalogPlan(planId)!
    const { data: shop } = await admin.from('shops')
      .select('*').eq('owner_id', user.id).maybeSingle().throwOnError()
    // 005H: a subscription is bought for an existing shop (a new seller opens the shop on Free first), in Sandbox exactly as in Live.
    check(shop && shop.id === shopId && shop.is_active && !shopDraft, 403, 'Първо отвори магазина.')
    if (live) {
      check(subscriptionAccess(process.env, shop.id), 403)
      check(!shop.stripe_subscription_id, 409, 'Първо сверете съществуващия абонамент.')
    }
    // One current subscription per user: a second purchase is refused (a change of plan goes through upgrade/downgrade instead).
    let { data: currentSub } = await admin.from('billing_subscriptions').select('checkout_id,shop_id,status,paid_until,subscription').eq('user_id', user.id)
      .not('status', 'in', '(canceled,incomplete_expired)').maybeSingle().throwOnError()
    check(!currentSub || (currentSub.status === 'incomplete' && !currentSub.paid_until && currentSub.shop_id === shop.id),
      409, 'Вече имаш абонамент. Смени плана от „Абонамент“.')
    const subscriptionId = live ? shop.stripe_live_subscription_id : null
    const customerId = shop.stripe_live_customer_id ?? null
    check(!subscriptionId, 409, 'Вече има абонамент.')
    const payload: Record<string, string> = {}
    // One price id per paid plan, from the environment; they must all be different.
    const priceIds = Object.fromEntries(['build', 'pro', 'business'].map(id => [id, stripeEnv(process.env, id.toUpperCase() + '_PRICE')]))
    const priceId = priceIds[planId]
    check(priceId && /^price_[a-zA-Z0-9]+$/.test(priceId) && new Set(Object.values(priceIds).filter(Boolean)).size === Object.values(priceIds).filter(Boolean).length, 503)
    // The amount must equal the catalog, and (live) the approved offer in the database, and the Stripe price itself (checked below).
    const amount = live
      ? (await admin.from('billing_live_offers').select('amount').eq('id', planId).eq('approved', true).single().throwOnError()).data?.amount
      : plan.priceCents
    check(Number.isSafeInteger(amount) && amount > 0 && amount === plan.priceCents, 503)
    const price = await stripe.prices.retrieve(priceId, { expand: ['product'] })
    check(priceMatches(price, priceId, amount, live) && typeof price.product === 'object' &&
      !price.product.deleted && price.product.active && price.product.livemode === live &&
      plan.stripeProductNames.includes(price.product.name), 503)

    // A declined or abandoned Checkout may already have an incomplete subscription.
    // Resume only its verified open session; never create a second subscription.
    let resumableSubscription: string | null = null
    if (currentSub) {
      const { data: binding } = await admin.from('billing_checkouts').select(BINDING_COLUMNS)
        .eq('id', currentSub.checkout_id).eq('user_id', user.id).single().throwOnError()
      check(binding && binding.state === 'pending' && binding.shop_id === shop.id && binding.price_id === priceId && binding.session_id,
        409, 'Вече има започнато плащане. Провери състоянието му.')
      const session = await stripe.checkout.sessions.retrieve(binding.session_id)
      check(session.livemode === Boolean(live) && session.mode === 'subscription' &&
        session.metadata?.printingbg_ref === binding.id && objectId(session.customer) === binding.customer &&
        objectId(session.subscription) === currentSub.subscription, 409, 'Провери състоянието на започнатото плащане.')
      if (session.status === 'expired') {
        const sub = await stripe.subscriptions.retrieve(currentSub.subscription)
        check(sub.livemode === Boolean(live) && ['canceled', 'incomplete_expired'].includes(sub.status), 409)
        await syncSubscription(context, binding as SubscriptionBinding, sub.id, {
          eventId: `retry:${binding.id}:${Date.now()}`, type: 'checkout.session.expired', created: Math.floor(Date.now() / 1000),
        })
        currentSub = null
      } else {
        check(session.status === 'open' && session.url, 409, 'Провери състоянието на започнатото плащане.')
        resumableSubscription = currentSub.subscription
      }
    }

    const { data: previous } = await admin.from('billing_checkouts').select('customer')
      .eq('user_id', user.id).eq('kind', 'subscription').order('created_at', { ascending: false })
      .limit(1).maybeSingle().throwOnError()
    check(!customerId || customerId === previous?.customer, 409)
    // Sandbox E2E only (never Live: sandboxSettings refuses live keys): the new customer gets its own Stripe Test Clock, so renewals,
    // failed renewals and the end of a period can be reproduced by advancing the clock.
    const clock = !live && !previous && process.env.STRIPE_MODE === 'sandbox' && process.env.PRINTINGBG_SANDBOX_TEST_CLOCK === 'true'
      ? await stripe.testHelpers.testClocks.create({ frozen_time: Math.floor(Date.now() / 1000), name: 'e2e-' + user.id.slice(0, 8) },
        { idempotencyKey: 'clock-' + user.id })
      : null
    const customer = previous ? await stripe.customers.retrieve(previous.customer) :
      await stripe.customers.create({ metadata: { printingbg_user: user.id }, ...(clock ? { test_clock: clock.id } : {}) },
        { idempotencyKey: (clock ? 'buyer-clock-' : 'buyer-') + user.id })
    check(!customer.deleted && customer.livemode === live && customer.metadata.printingbg_user === user.id, 403)
    const current = await stripe.subscriptions.list({ customer: customer.id, status: 'all', limit: 100 })
    check(!current.has_more && current.data.every(s => ['canceled', 'incomplete_expired'].includes(s.status) ||
      (s.status === 'incomplete' && s.id === resumableSubscription)), 409)
    return checkout(context, {
      kind: 'subscription', plan_id: planId, price_id: priceId, amount, payload,
      shop_id: shop.id, customer: customer.id,
    })
  })
}
