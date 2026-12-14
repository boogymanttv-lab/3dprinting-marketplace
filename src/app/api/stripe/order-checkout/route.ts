import { productionBilling } from '@/lib/billing/legacy'
import { legacyBuyer, legacyOrder, sellerRail } from '@/lib/billing/legacy-actions'
import { createAdminClient } from '@/lib/supabase/admin'
import { authenticated, billingResponse } from '@/lib/stripe'
import { refreshAccount } from '@/lib/billing/connect'
import { checkout } from '@/lib/billing/checkout'
import { livePilotAllows, check, orderAmounts } from '@/lib/billing/policy'

export async function POST(request: Request) {
  return billingResponse(async () => {
    if (productionBilling()) {
      await legacyBuyer()
      const body = await request.clone().json().catch(() => null)
      check(typeof body?.listingId === 'string')
      const { data: listing } = await createAdminClient().from('listings').select('shop_id')
        .eq('id', body.listingId).eq('is_active', true).maybeSingle().throwOnError()
      if (await sellerRail('CARD', listing?.shop_id ?? null) === 'legacy') return legacyOrder(body)
    }
    const context = await authenticated()
    const { admin, user } = context
    const body = await request.json().catch(() => null)
    check(typeof body?.listingId === 'string')
    const { deliveryType, courier, address, phone, needsInvoice } = body
    check(typeof phone === 'string' && phone.trim() && phone.length <= 60)
    check(deliveryType === 'in_person' || (['office', 'address'].includes(deliveryType) &&
      ['econt', 'speedy', 'pigeon'].includes(courier) && typeof address === 'string' &&
      address.trim() && address.length <= 1000))
    const { data: listing } = await admin.from('listings')
      .select('id,shop_id,title,images,quantity,price,currency,is_request_order')
      .eq('id', body.listingId).eq('is_active', true).maybeSingle().throwOnError()
    check(listing && listing.currency?.toUpperCase() === 'EUR', 404)
    if (listing.is_request_order) {
      const { data } = await admin.from('request_offers').select('id,requests!request_id!inner(buyer_id)')
        .eq('listing_id', listing.id).eq('shop_id', listing.shop_id).eq('status', 'accepted')
        .eq('requests.buyer_id', user.id).maybeSingle().throwOnError()
      check(data, 403)
    }
    const { data: shop } = await admin.from('shops')
      .select(context.live ? 'id,owner_id,stripe_connect_account_id:stripe_live_connect_account_id,plan_id,plan_expires_at,plan_starts_at' : 'id,owner_id,stripe_connect_account_id,plan_id,plan_expires_at,plan_starts_at')
      .eq('id', listing.shop_id).eq('is_active', true).maybeSingle().throwOnError()
    check(shop?.stripe_connect_account_id && shop.owner_id !== user.id, 403)
    if (context.live) check(livePilotAllows(process.env, 'CARD', shop.id), 403)
    const inactive = Date.parse(shop.plan_expires_at) <= Date.now() || Date.parse(shop.plan_starts_at) > Date.now()
    const plan = context.live ? { fee_bps: 1000 } : (await admin.from('plans').select('fee_bps')
      .eq('id', inactive ? 'free' : shop.plan_id).single().throwOnError()).data
    const { quantity, amount, unit, fee } = orderAmounts(listing.price, body.quantity, listing.quantity, plan?.fee_bps)
    const account = shop.stripe_connect_account_id
    check(await refreshAccount(context, shop.id, account), 409, 'Магазинът още не приема картови плащания.')
    return checkout(context, {
      kind: 'order_payment', attempt: body.attempt, account_id: account, shop_id: shop.id, amount, fee,
      payload: {
        listing_id: listing.id, title: listing.title, image: listing.images?.[0], unit, quantity,
        phone: phone.trim(), needs_invoice: needsInvoice === true,
        shipping: deliveryType === 'in_person' ? { delivery_type: deliveryType } :
          { delivery_type: deliveryType, courier, address: address.trim() },
      },
    })
  })
}
