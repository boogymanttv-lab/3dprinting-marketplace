import { MfgHttpError, UUID, mfgContext, mfgResponse } from '@/lib/manufacturing/server'
import { POST as createOrder } from '@/app/api/orders/route'

export const dynamic = 'force-dynamic'
export const maxDuration = 30
/** Accept ONE offer and (for pay-on-delivery / in-person) create the order in the same step, reusing the two existing mechanisms instead of a parallel one:
 *   - accept_request_offer (the buyer's own session; it declines the other offers and closes the request atomically), and
 *   - POST /api/orders (its attempt receipt makes the order idempotent; a retry returns the same order).
 *  A repeated call is safe: an already accepted offer is not accepted again and an existing order is returned. Card payment continues in the existing checkout (`next`). */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return mfgResponse(async () => {
    const { id } = await params
    if (!UUID.test(id)) throw new MfgHttpError(404, 'Not found')
    const { user, supabase, admin } = await mfgContext()
    const b = await request.json().catch(() => null) as Record<string, unknown> | null
    if (!b || typeof b.offer_id !== 'string' || !UUID.test(b.offer_id)) throw new MfgHttpError(400, 'Невалидна заявка.')
    const { data: req } = await supabase.from('requests').select('id, buyer_id, status').eq('id', id).maybeSingle()
    if (!req || req.buyer_id !== user.id) throw new MfgHttpError(403, 'Нямаш достъп до това действие.')
    const readOffer = async () => (await supabase.from('request_offers').select('id, request_id, status, listing_id').eq('id', b.offer_id as string).maybeSingle()).data
    let offer = await readOffer()
    if (!offer || offer.request_id !== id) throw new MfgHttpError(404, 'Not found')
    if (offer.status === 'declined') throw new MfgHttpError(409, 'Офертата вече не е активна.')
    if (offer.status === 'pending') {
      const accepted = await supabase.rpc('accept_request_offer', { p_offer_id: offer.id })
      if (accepted.error) { offer = await readOffer(); if (!offer || offer.status !== 'accepted') throw new Error(accepted.error.message) } else offer = await readOffer()
    }
    if (!offer?.listing_id) throw new Error('accept')
    const listingId = offer.listing_id as string
    const next = `/listings/${listingId}?fromRequest=1`
    const method = b.payment_method
    if (method !== 'cod' && method !== 'in_person') return { accepted: true, listing_id: listingId, order_id: null, next }

    const existing = await admin.from('orders').select('id').eq('listing_id', listingId).eq('buyer_id', user.id).neq('status', 'cancelled').limit(1).maybeSingle()
    if (existing.data) return { accepted: true, listing_id: listingId, order_id: existing.data.id as string, next }

    const headers = new Headers(request.headers); headers.delete('content-length'); headers.set('content-type', 'application/json')
    const res = await createOrder(new Request(new URL('/api/orders', request.url), {
      method: 'POST', headers,
      body: JSON.stringify({ payment_method: method, listing_id: listingId, quantity: 1, attempt: b.attempt, buyer_phone: b.buyer_phone, shipping_address: b.shipping_address, needs_invoice: b.needs_invoice === true }),
    }))
    const out = await res.json().catch(() => null) as { order?: { id?: string }; error?: string } | null
    if (!res.ok || !out?.order?.id) {
      // the offer is already accepted: the buyer can retry the order step (same attempt = same order) or finish in the normal checkout
      throw new MfgHttpError(res.status === 400 ? 400 : 409, out?.error ?? 'Офертата е приета, но поръчката не бе създадена. Опитай отново.')
    }
    return { accepted: true, listing_id: listingId, order_id: out.order.id, next }
  })
}
