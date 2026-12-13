import { createHash } from 'node:crypto'
import { NextResponse } from 'next/server'
import { analyticsEnabled } from '@/lib/analytics'
import { liveCheckoutId, type ConfirmedCheckout } from '@/lib/analytics-checkout'
import { stripe } from '@/lib/stripe'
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
    const session = await stripe.checkout.sessions.retrieve(sessionId)
    const metadata = session.metadata ?? {}
    if (!session.livemode || session.status !== 'complete') return result(null, 404)

    const admin = createAdminClient()
    // Keep Stripe and internal account identifiers out of the analytics payload.
    const conversionId = createHash('sha256').update(`3dprintingbg:checkout:${session.id}`).digest('hex')

    if (session.mode === 'subscription') {
      const { interval, plan_id: planId, shop_id: shopId, owner_id: ownerId, mode } = metadata
      const shopCreated = mode === 'create_shop'
      if (!planId || (interval !== 'monthly' && interval !== 'yearly') ||
          (shopCreated ? ownerId !== user.id : !shopId)) return result(null, 404)
      const subscription = typeof session.subscription === 'string' ? session.subscription : session.subscription?.id
      if (!subscription) return result(null, 404)

      let shops = admin.from('shops').select('id').eq('owner_id', user.id)
      if (shopCreated) shops = shops.eq('stripe_customer_id', typeof session.customer === 'string' ? session.customer : session.customer?.id ?? '')
      else shops = shops.eq('id', shopId)
      const { data: shop, error } = await shops.eq('stripe_subscription_id', subscription).eq('plan_id', planId).maybeSingle()
      if (error) return result(null, 503)
      if (!shop || session.payment_status === 'unpaid') return result(null, 202)
      const { status } = await stripe.subscriptions.retrieve(subscription)
      if (status !== 'active' && status !== 'trialing') return result(null, 404)
      return result({ kind: 'subscription', conversionId, interval, shopCreated })
    }

    if (session.mode !== 'payment') return result(null, 404)
    const creditsTopup = metadata.mode === 'credits_topup'
    const orderPayment = metadata.mode === 'order_payment'
    if ((!creditsTopup && !orderPayment) || (creditsTopup ? metadata.user_id : metadata.buyer_id) !== user.id) return result(null, 404)
    if (session.payment_status !== 'paid') return result(null, 202)
    const currency = session.currency?.toUpperCase()
    // These are the two-decimal currencies used by the marketplace and the credits checkout.
    if (!currency || !/^(EUR|BGN|USD)$/.test(currency) || !session.amount_total || session.amount_total < 0) return result(null, 404)
    const value = session.amount_total / 100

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
      .eq('buyer_id', user.id).eq('payment_method', 'card').eq('stripe_payment_intent_id', intent).limit(1).maybeSingle()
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
