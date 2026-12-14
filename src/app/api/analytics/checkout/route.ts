import { createHash } from 'node:crypto'
import { NextResponse } from 'next/server'
import { analyticsEnabled } from '@/lib/analytics'
import { liveCheckoutId, type ConfirmedCheckout } from '@/lib/analytics-checkout'
import { billing } from '@/lib/stripe'
import { legacyConversion } from '@/lib/billing/legacy-analytics'
import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'

function result(data: ConfirmedCheckout | null, status = 200) {
  return NextResponse.json(data, { status, headers: { 'Cache-Control': 'no-store' } })
}

export async function POST(request: Request) {
  if (!analyticsEnabled) return result(null, 404)
  const body = await request.json().catch(() => null)
  const sessionId = body?.sessionId
  if (typeof sessionId !== 'string' || !liveCheckoutId.test(sessionId)) return result(null, 400)

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return result(null, 401)

  try {
    if (process.env.STRIPE_MODE === 'legacy') {
      const confirmed = await legacyConversion(user.id, sessionId)
      return result(confirmed.data, confirmed.status)
    }
    const admin = createAdminClient()
    const { data: binding, error: bindingError } = await admin.from('billing_checkouts').select('id,account_id,user_id,kind,payload,shop_id,plan_id,state,amount')
      .eq('session_id', sessionId).eq('user_id', user.id).maybeSingle()
    if (bindingError) return result(null, 503)
    if (!binding && process.env.STRIPE_MODE === 'live') {
      const confirmed = await legacyConversion(user.id, sessionId)
      return result(confirmed.data, confirmed.status)
    }
    if (!binding || binding.user_id !== user.id) return result(null, 404)
    const { stripe } = await billing()
    if (binding.state !== 'paid') return result(null, 202)
    const session = await stripe.checkout.sessions.retrieve(sessionId, {}, binding.account_id
      ? { stripeAccount: binding.account_id } : {})
    if (!session.livemode || session.status !== 'complete' || session.id !== sessionId ||
        session.metadata?.printingbg_ref !== binding.id || session.currency !== 'eur' ||
        session.amount_total !== binding.amount) return result(null, 404)
    if (session.payment_status !== 'paid') return result(null, 202)

    // Keep Stripe and internal account identifiers out of the analytics payload.
    const conversionId = createHash('sha256').update(`3dprintingbg:checkout:${session.id}`).digest('hex')

    if (session.mode === 'subscription') {
      const { plan_id: planId, shop_id: shopId } = binding
      const shopCreated = !!binding.payload?.name
      if (binding.kind !== 'subscription' || !planId || !shopId) return result(null, 404)
      const subscription = typeof session.subscription === 'string' ? session.subscription : session.subscription?.id
      if (!subscription) return result(null, 404)

      let shops = admin.from('shops').select('id').eq('owner_id', user.id)
      if (shopCreated) shops = shops.eq('stripe_live_customer_id', typeof session.customer === 'string' ? session.customer : session.customer?.id ?? '')
      else shops = shops.eq('id', shopId)
      const { data: shop, error } = await shops.eq('stripe_live_subscription_id', subscription).eq('billing_live_plan_id', planId).maybeSingle()
      if (error) return result(null, 503)
      if (!shop) return result(null, 202)
      const { status } = await stripe.subscriptions.retrieve(subscription)
      if (status !== 'active' && status !== 'trialing') return result(null, 404)
      return result({ kind: 'subscription', conversionId, interval: 'monthly', shopCreated })
    }

    if (session.mode !== 'payment') return result(null, 404)
    const creditsTopup = binding.kind === 'credits_topup'
    if (!creditsTopup && binding.kind !== 'order_payment') return result(null, 404)
    const currency = 'EUR'
    const value = binding.amount / 100

    if (creditsTopup) {
      const { data: credit, error } = await admin.from('credit_transactions').select('id')
        .eq('user_id', user.id).eq('type', 'topup').eq('stripe_session_id', session.id).maybeSingle()
      if (error) return result(null, 503)
      if (!credit) return result(null, 202)
      return result({ kind: 'credits', conversionId, currency, value })
    }

    const intent = typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id
    if (!intent) return result(null, 404)
    const { data: order, error } = await admin.from('orders').select('listing_id, quantity, listing_price')
      .eq('buyer_id', user.id).eq('stripe_v2_order', true).eq('payment_method', 'card').eq('stripe_payment_intent_id', intent).limit(1).maybeSingle()
    if (error) return result(null, 503)
    if (!order) return result(null, 202)
    return result({
      kind: 'order', conversionId, currency, value,
      itemId: order.listing_id, quantity: order.quantity, unitPrice: order.listing_price,
    })
  } catch (error) {
    if (error instanceof Error && 'statusCode' in error && error.statusCode === 404) return result(null, 404)
    return result(null, 503)
  }
}
