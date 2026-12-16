import Stripe from 'stripe'
import { billingResponse } from '../stripe'
import { legacy, verifyLegacyEvent } from './legacy'
import { check, objectId } from './policy'
import { TOPUP_PACKAGES } from '../credits'
import { sendOrderConfirmation } from '../email'
import { applyPlanLimitAndNotify } from '../plan-limits'

type LegacyContext = Awaited<ReturnType<typeof legacy>>

const checkoutReturns: Record<string, string> = {
  credits_topup: '/dashboard/credits', order_payment: '/dashboard/my-orders',
  create_shop: '/open-shop/success', upgrade: '/dashboard/settings',
}

export function legacyCheckoutKind(session: Stripe.Checkout.Session, base: string) {
  const meta = session.metadata
  if (session.livemode !== true || session.status !== 'complete' || session.payment_status !== 'paid' ||
      !session.id.startsWith('cs_live_') || !meta || meta.printingbg_ref || !session.success_url) return null
  const kind = meta.mode ?? (meta.shop_id && meta.plan_id ? 'upgrade' : '')
  const path = checkoutReturns[kind]
  if (!path) return null
  const url = new URL(session.success_url)
  const expectedMode = kind === 'create_shop' || kind === 'upgrade' ? 'subscription' : 'payment'
  const knownOrigin = url.origin === base || (base === 'https://www.3dprintingbg.com' && url.origin === 'https://3dprintingbg.com')
  return knownOrigin && url.pathname === path && session.mode === expectedMode ? kind : null
}

async function applyCheckout(ctx: LegacyContext, notice: Stripe.Checkout.Session) {
  const { stripe, admin, base } = ctx
  if (!legacyCheckoutKind(notice, base)) return
  const session = await stripe.checkout.sessions.retrieve(notice.id)
  const kind = legacyCheckoutKind(session, base)
  if (!kind) return
  const meta = session.metadata!
  if (kind === 'credits_topup') {
    const pkg = TOPUP_PACKAGES.find(item => item.id === meta.package_id)
    check(pkg && meta.user_id && session.currency === 'eur' &&
      session.amount_total === Math.round(pkg.eur * 100) &&
      meta.credits === String(pkg.credits + pkg.bonus))
    const { data: shop } = await admin.from('shops').select('id').eq('owner_id', meta.user_id).maybeSingle().throwOnError()
    if (!shop) return
    await admin.rpc('add_credits', {
      p_user: meta.user_id, p_amount: pkg.credits + pkg.bonus, p_type: 'topup',
      p_desc: 'Зареждане на кредити', p_session: session.id,
    }).throwOnError()
    return
  }
  if (kind === 'order_payment') {
    const intent = objectId(session.payment_intent)
    check(intent && meta.shop_id && meta.listing_id && meta.buyer_id)
    const payment = await stripe.paymentIntents.retrieve(intent)
    const { data: shop } = await admin.from('shops').select('stripe_connect_account_id').eq('id', meta.shop_id).maybeSingle().throwOnError()
    const quantity = Number(meta.quantity)
    const price = Number(meta.listing_price)
    const amount = Math.round(price * 100) * quantity
    const fee = Math.round(amount / 10)
    check(shop?.stripe_connect_account_id && payment.livemode && payment.status === 'succeeded' &&
      !payment.metadata?.printingbg_ref && payment.amount_received === amount && amount === session.amount_total &&
      payment.currency === session.currency && objectId(payment.transfer_data?.destination) === shop.stripe_connect_account_id &&
      payment.application_fee_amount === fee && Number.isSafeInteger(quantity) && quantity > 0 && amount > 0)
    const { data } = await admin.rpc('apply_legacy_card_order', { p_ref: intent, p_order: {
      listing_id: meta.listing_id, shop_id: meta.shop_id, buyer_id: meta.buyer_id,
      listing_title: meta.listing_title || '', listing_price: price, listing_image: meta.listing_image || null,
      quantity, total_amount: amount / 100, platform_fee: fee / 100, seller_amount: (amount - fee) / 100,
      buyer_phone: meta.phone || null, needs_invoice: meta.needs_invoice === 'true',
      shipping_address: meta.delivery_type === 'in_person' ? { delivery_type: 'in_person' } :
        { courier: meta.courier || null, delivery_type: meta.delivery_type || null, address: meta.address || '' },
    } }).throwOnError()
    if (!data) return
    const [{ data: buyer }, { data: seller }] = await Promise.all([
      admin.from('profiles').select('email,full_name').eq('id', meta.buyer_id).maybeSingle(),
      admin.from('shops').select('name,owner:profiles(email)').eq('id', meta.shop_id).maybeSingle(),
    ])
    const owner = Array.isArray(seller?.owner) ? seller.owner[0] : seller?.owner
    if (buyer?.email && owner?.email) {
      await sendOrderConfirmation(buyer.email, owner.email, {
        buyerName: buyer.full_name ?? 'Клиент', shopName: seller?.name ?? '', listingTitle: meta.listing_title || '',
        items: [{ title: meta.listing_title || '', quantity, price }], total: amount / 100, orderId: data,
      }).catch(() => undefined)
    }
    return
  }
  const customerId = objectId(session.customer)
  const subscriptionId = objectId(session.subscription)
  const interval = meta.interval
  check(customerId && subscriptionId && meta.plan_id && (interval === 'monthly' || interval === 'yearly'))
  const [{ data: plan }, sub] = await Promise.all([
    admin.from('plans').select('stripe_price_id_monthly,stripe_price_id_yearly').eq('id', meta.plan_id).maybeSingle().throwOnError(),
    stripe.subscriptions.retrieve(subscriptionId),
  ])
  const price = interval === 'monthly' ? plan?.stripe_price_id_monthly : plan?.stripe_price_id_yearly
  check(price && sub.livemode && sub.status === 'active' && objectId(sub.customer) === customerId &&
    sub.items.data.length === 1 && sub.items.data[0].price.id === price &&
    !sub.metadata?.printingbg_ref)
  const periodEnd = sub.items.data[0].current_period_end
  check(Number.isSafeInteger(periodEnd) && periodEnd * 1000 > Date.now(), 503)
  const expiry = new Date(periodEnd * 1000).toISOString()
  const planData = { plan_id: meta.plan_id, stripe_customer_id: customerId, stripe_subscription_id: sub.id,
    billing_interval: interval, plan_starts_at: null, plan_expires_at: expiry }
  if (kind === 'create_shop') {
    const customer = await stripe.customers.retrieve(customerId)
    check(!customer.deleted && customer.livemode && customer.metadata.user_id === meta.owner_id &&
      meta.owner_id && /^[a-z0-9_-]+$/.test(meta.slug ?? ''))
    const { data: existing } = await admin.from('shops').select('stripe_subscription_id').eq('owner_id', meta.owner_id).maybeSingle().throwOnError()
    if (existing?.stripe_subscription_id === sub.id) return
    check(!existing, 409)
    await admin.from('shops').insert({ ...planData, owner_id: meta.owner_id, name: meta.name || 'Моят магазин',
      slug: meta.slug, description: meta.description || null, city: meta.city || null, phone: meta.phone || null,
      company_name: meta.company_name || null, eik: meta.eik || null, vat_number: meta.vat_number || null,
      company_address: meta.company_address || null }).throwOnError()
    return
  }
  check(meta.shop_id && sub.metadata.shop_id === meta.shop_id)
  await admin.from('shops').update(planData).eq('id', meta.shop_id).eq('stripe_customer_id', customerId)
    .or('stripe_subscription_id.is.null,stripe_subscription_id.eq.' + sub.id).select('id').single().throwOnError()
}

export async function handleLegacyEvent(ctx: LegacyContext, event: Stripe.Event) {
  const { stripe, admin } = ctx
  switch (event.type) {
    case 'checkout.session.completed':
    case 'checkout.session.async_payment_succeeded':
      return applyCheckout(ctx, event.data.object)
    case 'customer.subscription.updated':
    case 'customer.subscription.deleted': {
      const id = event.data.object.id
      const { data: shop } = await admin.from('shops').select('id,stripe_customer_id')
        .eq('stripe_subscription_id', id).maybeSingle().throwOnError()
      if (!shop) return
      const sub = await stripe.subscriptions.retrieve(id)
      check(sub.livemode && !sub.metadata?.printingbg_ref &&
        (!shop.stripe_customer_id || objectId(sub.customer) === shop.stripe_customer_id))
      if (sub.status === 'canceled' || sub.status === 'incomplete_expired') {
        const { data } = await admin.from('shops').update({ plan_id: 'free', stripe_subscription_id: null,
          billing_interval: null, plan_expires_at: null }).eq('id', shop.id).eq('stripe_subscription_id', id)
          .select('id').maybeSingle().throwOnError()
        if (data) await applyPlanLimitAndNotify(admin, data.id)
      } else if (sub.status === 'active' && sub.items.data[0]?.current_period_end) {
        await admin.from('shops').update({ plan_expires_at: new Date(sub.items.data[0].current_period_end * 1000).toISOString() })
          .eq('id', shop.id).eq('stripe_subscription_id', id).throwOnError()
      }
      return
    }
    case 'account.updated': {
      const id = event.data.object.id
      check(!event.account || event.account === id)
      const { data: shop } = await admin.from('shops').select('id').eq('stripe_connect_account_id', id).maybeSingle().throwOnError()
      if (!shop) return
      const account = await stripe.accounts.retrieve(id)
      await admin.from('shops').update({ stripe_connect_onboarded: !!account.details_submitted,
        stripe_connect_charges_enabled: !!account.charges_enabled, stripe_connect_payouts_enabled: !!account.payouts_enabled })
        .eq('id', shop.id).eq('stripe_connect_account_id', id).throwOnError()
      return
    }
    // Main has no legacy financial-ledger mutations for these events. Reconcile
    // them on Stripe using proven local bindings rather than changing entitlements.
  }
}

export function legacyWebhook(request: Request) {
  return billingResponse(async () => {
    const event = verifyLegacyEvent(await request.text(), request.headers.get('stripe-signature') ?? '', process.env)
    await handleLegacyEvent(await legacy(), event)
    return { received: true }
  })
}

// Single-account mode: old Maistorix destination is decommissioned. Return 410 so Stripe stops retrying.
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- signature kept for the route and tests
export function legacySignatureOnly(_request: Request) {
  return billingResponse(async () => {
    check(false, 410, 'Endpoint деактивиран.')
  })
}
