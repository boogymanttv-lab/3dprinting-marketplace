import { createHash } from 'node:crypto'
import type { ConfirmedCheckout } from '../analytics-checkout'
import { legacy } from './legacy'
import { legacyCheckoutKind } from './legacy-webhook'
import { objectId } from './policy'

export async function legacyConversion(user: string, id: string): Promise<{ data: ConfirmedCheckout | null; status: number }> {
  const { stripe, admin, base } = await legacy()
  const session = await stripe.checkout.sessions.retrieve(id)
  const kind = legacyCheckoutKind(session, base)
  if (!kind || session.id !== id) return { data: null, status: 404 }
  const meta = session.metadata!
  const conversionId = createHash('sha256').update('3dprintingbg:checkout:' + id).digest('hex')
  if (kind === 'upgrade' || kind === 'create_shop') {
    const interval = meta.interval
    const subscription = objectId(session.subscription)
    if (!subscription || (interval !== 'monthly' && interval !== 'yearly')) return { data: null, status: 404 }
    const result = await admin.from('shops').select('id').eq('owner_id', user)
      .eq('stripe_customer_id', objectId(session.customer) ?? '').eq('stripe_subscription_id', subscription)
      .eq('plan_id', meta.plan_id).maybeSingle().throwOnError()
    return result.data
      ? { data: { kind: 'subscription', conversionId, interval, shopCreated: kind === 'create_shop' }, status: 200 }
      : { data: null, status: 202 }
  }
  const currency = session.currency?.toUpperCase()
  if (!currency || !['EUR','BGN','USD'].includes(currency) || !session.amount_total || session.amount_total < 0 ||
      user !== (kind === 'credits_topup' ? meta.user_id : meta.buyer_id)) return { data: null, status: 404 }
  const value = session.amount_total / 100
  if (kind === 'credits_topup') {
    const { data: credit } = await admin.from('credit_transactions').select('id').eq('user_id', user)
      .eq('type', 'topup').eq('stripe_session_id', id).maybeSingle().throwOnError()
    return credit ? { data: { kind: 'credits', conversionId, currency, value }, status: 200 } : { data: null, status: 202 }
  }
  const { data: order } = await admin.from('orders').select('listing_id, quantity, listing_price')
    .eq('buyer_id', user).eq('payment_method', 'card').eq('stripe_v2_order', false)
    .eq('stripe_payment_intent_id', objectId(session.payment_intent) ?? '').limit(1).maybeSingle().throwOnError()
  return order ? { status: 200, data: { kind: 'order', conversionId, currency, value, itemId: order.listing_id,
    quantity: order.quantity, unitPrice: order.listing_price } } : { data: null, status: 202 }
}
