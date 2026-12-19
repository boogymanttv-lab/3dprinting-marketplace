import type Stripe from 'stripe'
import type { authenticated } from '../stripe'
import { check, objectId } from './policy'

export type Buyer = Awaited<ReturnType<typeof authenticated>>
type Draft = {
  kind: 'subscription' | 'order_payment' | 'ad_campaign'
  attempt?: string
  shop_id: string | null
  payload: Record<string, unknown>
  amount: number
  fee?: number
  account_id?: string
  plan_id?: string
  price_id?: string
  customer?: string
}

export function checkoutParams(draft: Draft, id: string, base: string): Stripe.Checkout.SessionCreateParams {
  const metadata = { printingbg_ref: id }
  const common = { adaptive_pricing: { enabled: false }, payment_method_types: ['card'] as ['card'], metadata }
  const suffix = 'session_id={CHECKOUT_SESSION_ID}'
  if (draft.kind === 'subscription') {
    return {
      ...common, mode: 'subscription', customer: draft.customer,
      line_items: [{ price: draft.price_id, quantity: 1 }],
      subscription_data: { metadata },
      success_url: base + (draft.shop_id ? '/dashboard/subscription?purchased=1&' : '/open-shop/success?') + suffix,
      cancel_url: base + (draft.shop_id ? '/dashboard/subscription?purchase_cancelled=1' : '/plans?cancelled=1'),
    }
  }
  if (draft.kind === 'ad_campaign') {
    // 005J: platform charge (no connected account, no fee). The session lives 31 minutes and the campaign's capacity hold is 45, so a late payment can never oversell a position.
    return {
      ...common, mode: 'payment', expires_at: Math.floor(Date.now() / 1000) + 31 * 60,
      line_items: [{ price_data: { currency: 'eur', unit_amount: draft.amount, product_data: { name: String(draft.payload.title) } }, quantity: 1 }],
      payment_intent_data: { metadata },
      success_url: base + '/dashboard/ads?paid=1&' + suffix,
      cancel_url: base + '/dashboard/ads?cancelled=1',
    }
  }
  const item = draft.payload
  return {
    ...common, mode: 'payment',
    line_items: [{
      price_data: { currency: 'eur', unit_amount: Number(item.unit), product_data: { name: String(item.title) } },
      quantity: Number(item.quantity),
    }],
    payment_intent_data: { metadata, application_fee_amount: draft.fee },
    success_url: base + '/dashboard/my-orders/payment?' + suffix,
    cancel_url: base + '/listings/' + item.listing_id + '?order_cancelled=1',
  }
}

export async function checkout(buyer: Buyer, draft: Draft, retried = false): Promise<{ sessionId: string; url: string }> {
  const { admin, stripe, user, base, live } = buyer
  const sessionPrefix = live ? 'cs_live_' : 'cs_test_'
  const table = () => admin.from('billing_checkouts')
  if (draft.kind !== 'subscription') {
    check(typeof draft.attempt === 'string' && /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(draft.attempt))
  }
  let id: string
  const { data, error } = await table().insert({ ...draft, user_id: user.id }).select('id').single()
  if (error) {
    if (draft.kind === 'order_payment') check(error.code !== 'P0001', 409, 'Наличността или цената се промени.')
    check(error.code === '23505', 503)
    let query = table().select('*').eq('user_id', user.id).eq('kind', draft.kind).eq('state', 'pending')
    if (draft.attempt) query = query.eq('attempt', draft.attempt)
    const { data: prior } = await query.maybeSingle().throwOnError()
    // An expired Stripe session cannot be paid. Release only this verified pending attempt before retrying.
    if (draft.kind === 'subscription' && prior?.session_id && !retried) {
      const old = await stripe.checkout.sessions.retrieve(prior.session_id)
      check(old.livemode === Boolean(live) && old.mode === 'subscription' && old.metadata?.printingbg_ref === prior.id &&
        objectId(old.customer) === prior.customer, 409)
      if (old.status === 'expired') {
        await table().update({ state: 'expired' }).eq('id', prior.id).eq('state', 'pending').throwOnError()
        return checkout(buyer, draft, true)
      }
    }
    // 005H: the seller left Checkout for one plan and now picks another. The old session is closed at Stripe first (an open session
    // could still be paid), then the old attempt is marked expired, and a new one is created once.
    if (draft.kind === 'subscription' && prior && prior.price_id !== draft.price_id && !retried) {
      if (prior.session_id) {
        const old = await stripe.checkout.sessions.retrieve(prior.session_id)
        check(old.livemode === Boolean(live) && old.metadata?.printingbg_ref === prior.id, 409)
        if (old.status === 'open') await stripe.checkout.sessions.expire(old.id)
        else check(old.status === 'expired', 409, 'Вече има започнато плащане. Провери състоянието му.')
      }
      await table().update({ state: 'expired' }).eq('id', prior.id).eq('state', 'pending').throwOnError()
      return checkout(buyer, draft, true)
    }
    const { isDeepStrictEqual } = await import('node:util')
    const payload = JSON.parse(JSON.stringify(draft.payload))
    if (draft.kind === 'subscription' && payload.slug) payload.slug = prior?.payload.slug
    check(prior && prior.price_id === (draft.price_id ?? null) && prior.customer === (draft.customer ?? null) &&
      prior.account_id === (draft.account_id ?? null) && prior.amount === draft.amount && prior.fee === (draft.fee ?? 0) &&
      prior.shop_id === draft.shop_id && isDeepStrictEqual(prior.payload, payload) &&
      Date.now() - Date.parse(prior.created_at) < 23 * 3600000, 409, 'Вече има започнато плащане. Провери състоянието му.')
    if (prior.session_id) {
      const session = await stripe.checkout.sessions.retrieve(prior.session_id, {}, { stripeAccount: draft.account_id })
      check(session.id.startsWith(sessionPrefix) && session.livemode === Boolean(live) && session.status === 'open' && session.metadata?.printingbg_ref === prior.id && session.url, 409)
      return { sessionId: session.id, url: session.url }
    }
    id = prior.id
    draft = prior
  } else {
    id = data.id
  }
  const session = await stripe.checkout.sessions.create(checkoutParams(draft, id, base), {
    stripeAccount: draft.account_id ?? undefined, idempotencyKey: 'checkout-' + id,
  })
  check(session.id.startsWith(sessionPrefix) && session.livemode === Boolean(live) && session.amount_total === draft.amount && session.currency === 'eur' &&
    session.metadata?.printingbg_ref === id && session.url, 503)
  await table().update({ session_id: session.id }).eq('id', id).select('id').single().throwOnError()
  return { sessionId: session.id, url: session.url }
}
