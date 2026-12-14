import type Stripe from 'stripe'
import { createAdminClient } from '../supabase/admin'
import { createClient } from '../supabase/server'
import { TOPUP_PACKAGES } from '../credits'
import { check, livePilotAllows } from './policy'
import { legacy } from './legacy'

export async function legacyBuyer() {
  const db = await createClient()
  const { data: { user } } = await db.auth.getUser()
  check(user, 401)
  return user
}

export async function sellerRail(capability: 'CONNECT' | 'CARD' | 'SUBSCRIPTIONS', shopId: string | null) {
  if (!shopId) return 'legacy'
  const admin = createAdminClient()
  const { data: shop } = await admin.from('shops').select('*').eq('id', shopId).maybeSingle().throwOnError()
  if (!shop) return 'legacy'
  if (capability === 'SUBSCRIPTIONS') {
    if (shop.stripe_subscription_id || shop.stripe_customer_id) return 'legacy'
    if (shop.stripe_live_subscription_id) return 'live'
    const { data: reserved } = await admin.from('billing_checkouts').select('id')
      .eq('shop_id', shop.id).eq('kind', 'subscription').in('state', ['pending', 'paid']).limit(1).maybeSingle().throwOnError()
    if (reserved) return 'live'
  } else {
    // Existing legacy sellers remain on that rail. The pilot uses independently
    // onboarded sellers, so there is no overlap with in-flight Destination Charges.
    if (shop.stripe_connect_account_id) return 'legacy'
    if (capability === 'CONNECT' && shop.stripe_live_connect_account_id) return 'live'
  }
  return livePilotAllows(process.env, capability, shop.id) ? 'live' : 'legacy'
}

function attemptKey(value: unknown, scope: string) {
  return typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value)
    ? 'printingbg-legacy-' + scope + '-' + value : undefined
}

async function start(stripe: Stripe, params: Stripe.Checkout.SessionCreateParams, key?: string) {
  const session = await stripe.checkout.sessions.create(params, { idempotencyKey: key })
  check(session.livemode && session.id.startsWith('cs_live_') && session.url, 503)
  return { url: session.url, sessionId: session.id }
}

export async function legacyTopup(body: Record<string, unknown> | null) {
  const user = await legacyBuyer()
  const pkg = TOPUP_PACKAGES.find(p => p.id === body?.packageId)
  check(pkg)
  const { stripe, admin, base } = await legacy()
  const { data: shop } = await admin.from('shops').select('id').eq('owner_id', user.id).maybeSingle().throwOnError()
  check(shop, 403)
  const credits = pkg.credits + pkg.bonus
  return start(stripe, { mode: 'payment', customer_email: user.email,
    line_items: [{ price_data: { currency: 'eur', unit_amount: Math.round(pkg.eur * 100),
      product_data: { name: credits + ' кредита — 3DPrintingBG' } }, quantity: 1 }],
    success_url: base + '/dashboard/credits?topup=success&session_id={CHECKOUT_SESSION_ID}',
    cancel_url: base + '/dashboard/credits?topup=cancelled',
    metadata: { mode: 'credits_topup', user_id: user.id, credits: String(credits), package_id: pkg.id },
  }, attemptKey(body?.attempt, user.id))
}

export async function legacyPortal() {
  const user = await legacyBuyer()
  const { stripe, admin, base } = await legacy()
  const { data: shop } = await admin.from('shops').select('stripe_customer_id').eq('owner_id', user.id).maybeSingle().throwOnError()
  check(shop?.stripe_customer_id, 403)
  const customer = await stripe.customers.retrieve(shop.stripe_customer_id)
  check(!customer.deleted && customer.livemode &&
    (!customer.metadata.user_id || customer.metadata.user_id === user.id) && !customer.metadata.printingbg_user, 403)
  const session = await stripe.billingPortal.sessions.create({ customer: customer.id, return_url: base + '/dashboard/settings' })
  check(session.livemode && session.url, 503)
  return { url: session.url }
}

export async function legacyOrder(body: Record<string, unknown> | null) {
  const user = await legacyBuyer()
  const { stripe, admin, base } = await legacy()
  const quantity = Number(body?.quantity)
  const delivery = typeof body?.deliveryType === 'string' ? body.deliveryType : ''
  const trim = (value: unknown) => typeof value === 'string' ? value.trim().slice(0, 480) : ''
  check(body && typeof body.listingId === 'string' && Number.isSafeInteger(quantity) && quantity > 0 &&
    trim(body.phone) && (delivery === 'in_person' ||
      (['office', 'address'].includes(delivery) && ['econt', 'speedy', 'pigeon'].includes(trim(body.courier)) &&
        trim(body.address))))
  const { data: listing } = await admin.from('listings')
    .select('id,shop_id,title,images,quantity,price,currency,is_request_order')
    .eq('id', body.listingId).eq('is_active', true).maybeSingle().throwOnError()
  check(listing && listing.quantity >= quantity, 409)
  if (listing.is_request_order) {
    const { data: offer } = await admin.from('request_offers').select('id,requests!request_id!inner(buyer_id)')
      .eq('listing_id', listing.id).eq('shop_id', listing.shop_id).eq('status', 'accepted')
      .eq('requests.buyer_id', user.id).maybeSingle().throwOnError()
    check(offer, 403)
  }
  const { data: shop } = await admin.from('shops').select('id,owner_id,stripe_connect_account_id')
    .eq('id', listing.shop_id).eq('is_active', true).maybeSingle().throwOnError()
  check(shop?.stripe_connect_account_id && user.id !== shop.owner_id, 403)
  const seller = await stripe.accounts.retrieve(shop.stripe_connect_account_id)
  check(seller.charges_enabled && seller.id === shop.stripe_connect_account_id, 409)
  const price = Math.round(listing.price * 100)
  const fee = Math.round(price * quantity / 10)
  const currency = String(listing.currency ?? 'EUR').toLowerCase()
  check(price > 0 && ['eur', 'bgn'].includes(currency))
  return start(stripe, { mode: 'payment', customer_email: user.email,
    line_items: [{ price_data: { currency, unit_amount: price, product_data: { name: listing.title } }, quantity }],
    payment_intent_data: { application_fee_amount: fee, transfer_data: { destination: seller.id } },
    success_url: base + '/dashboard/my-orders?success=1&session_id={CHECKOUT_SESSION_ID}',
    cancel_url: base + '/listings/' + listing.id + '?order_cancelled=1',
    metadata: { mode: 'order_payment', listing_id: listing.id, shop_id: shop.id, buyer_id: user.id,
      quantity: String(quantity), listing_price: String(price / 100), listing_title: trim(listing.title),
      listing_image: trim(listing.images?.[0]), delivery_type: delivery, courier: trim(body.courier),
      address: trim(body.address), phone: trim(body.phone), needs_invoice: String(body.needsInvoice === true) },
  }, attemptKey(body.attempt, user.id))
}

export async function legacySubscription(body: Record<string, unknown> | null) {
  const user = await legacyBuyer()
  check(body && (body.interval === 'monthly' || body.interval === 'yearly') && typeof body.planId === 'string')
  const { stripe, admin, base } = await legacy()
  const { data: plan } = await admin.from('plans').select('stripe_price_id_monthly,stripe_price_id_yearly')
    .eq('id', body.planId).maybeSingle().throwOnError()
  const priceId = body.interval === 'monthly' ? plan?.stripe_price_id_monthly : plan?.stripe_price_id_yearly
  check(priceId, 404)
  const price = await stripe.prices.retrieve(priceId)
  check(price.livemode && price.active && price.recurring, 503)
  const { data: shop } = await admin.from('shops').select('*').eq('owner_id', user.id).maybeSingle().throwOnError()
  const draft = typeof body.shopDraft === 'object' && body.shopDraft ? body.shopDraft as Record<string, unknown> : null
  check(shop ? shop.id === body.shopId && !draft : !body.shopId && draft, 403)
  check(!shop?.stripe_subscription_id && !shop?.stripe_live_subscription_id, 409)
  const metadata: Record<string, string> = { plan_id: body.planId, interval: body.interval }
  if (shop) metadata.shop_id = shop.id
  else {
    check(draft && typeof draft.name === 'string' && draft.name.trim() &&
      typeof draft.slug === 'string' && /^[a-z0-9_-]+$/.test(draft.slug))
    for (const field of ['name','slug','description','city','phone','company_name','eik','vat_number','company_address']) {
      const value = draft[field]
      if (typeof value === 'string') metadata[field] = value.slice(0,480)
    }
    metadata.owner_id = user.id
    metadata.mode = 'create_shop'
  }
  const customer = shop?.stripe_customer_id ? await stripe.customers.retrieve(shop.stripe_customer_id) :
    await stripe.customers.create({ email: user.email, metadata: { user_id: user.id, ...(shop ? { shop_id: shop.id } : {}) } },
      { idempotencyKey: 'printingbg-legacy-customer-' + user.id })
  check(!customer.deleted && customer.livemode && (!customer.metadata.user_id || customer.metadata.user_id === user.id), 403)
  if (shop && !shop.stripe_customer_id) await admin.from('shops').update({ stripe_customer_id: customer.id })
    .eq('id', shop.id).is('stripe_customer_id', null).throwOnError()
  const existing = await stripe.subscriptions.list({ customer: customer.id, status: 'all', limit: 100 })
  check(!existing.has_more && existing.data.every(sub => ['canceled','incomplete_expired'].includes(sub.status)), 409)
  const pending = await stripe.checkout.sessions.list({ customer: customer.id, status: 'open', limit: 100 })
  check(!pending.has_more, 409)
  const prior = pending.data.find(session => session.mode === 'subscription')
  if (prior) {
    check(prior.livemode && prior.url && prior.metadata?.plan_id === body.planId && prior.metadata?.interval === body.interval, 409)
    return { url: prior.url, sessionId: prior.id }
  }
  return start(stripe, { mode: 'subscription', customer: customer.id, line_items: [{ price: priceId, quantity: 1 }],
    metadata, subscription_data: { metadata: { ...(shop ? { shop_id: shop.id } : { owner_id: user.id }),
      plan_id: body.planId, interval: body.interval } },
    success_url: base + (shop ? '/dashboard/settings?upgraded=1&' : '/open-shop/success?') + 'session_id={CHECKOUT_SESSION_ID}',
    cancel_url: base + (shop ? '/dashboard/settings?upgrade_cancelled=1' : '/open-shop?cancelled=1'),
  }, 'printingbg-legacy-subscription-' + customer.id + '-' + priceId + '-' + Math.floor(Date.now() / 3600000))
}

export async function legacyConnect(action: 'dashboard' | 'onboard') {
  const user = await legacyBuyer()
  const { stripe, admin, base } = await legacy()
  const { data: shop } = await admin.from('shops').select('id,stripe_connect_account_id')
    .eq('owner_id', user.id).maybeSingle().throwOnError()
  check(shop?.stripe_connect_account_id, 403, 'Няма съществуващ Stripe акаунт.')
  const account = await stripe.accounts.retrieve(shop.stripe_connect_account_id)
  check(account.id === shop.stripe_connect_account_id &&
    (!account.metadata?.shop_id || account.metadata.shop_id === shop.id), 403)
  if (action === 'dashboard') return { url: (await stripe.accounts.createLoginLink(account.id)).url }
  return { url: (await stripe.accountLinks.create({ account: account.id, type: 'account_onboarding',
    refresh_url: base + '/api/stripe/connect/onboard', return_url: base + '/dashboard/settings?connect_return=1' })).url }
}
