import { createClient } from '@/lib/supabase/server'
import { NextResponse } from 'next/server'
import { syncPublicShops } from '@/lib/cache-sync'

export async function POST(request: Request) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await request.json().catch(() => null)
  if (!body) return NextResponse.json({ error: 'Invalid body' }, { status: 400 })

  const { orderId, shopId, listingId, rating, comment } = body

  if (!orderId || !shopId || !listingId || !rating) {
    return NextResponse.json({ error: 'Missing fields' }, { status: 400 })
  }

  if (rating < 1 || rating > 5) {
    return NextResponse.json({ error: 'Оценката трябва да е между 1 и 5' }, { status: 400 })
  }

  // Verify the order belongs to this user and is completed, and that the shop and listing
  // being reviewed really are part of that order (never trust ids sent by the client).
  const { data: order } = await supabase
    .from('orders')
    .select('id, shop_id, order_items(listing_id)')
    .eq('id', orderId)
    .eq('buyer_id', user.id)
    .eq('status', 'completed')
    .maybeSingle()

  if (!order) {
    return NextResponse.json({ error: 'Поръчката не е намерена или не е завършена' }, { status: 403 })
  }
  const orderListingIds = ((order.order_items ?? []) as { listing_id: string | null }[]).map(item => item.listing_id)
  if (order.shop_id !== shopId || !orderListingIds.includes(listingId)) {
    return NextResponse.json({ error: 'Отзивът не съответства на поръчката' }, { status: 400 })
  }

  // Check for duplicate
  const { data: existing } = await supabase
    .from('reviews')
    .select('id')
    .eq('order_id', orderId)
    .maybeSingle()

  if (existing) {
    return NextResponse.json({ error: 'Вече имаш отзив за тази поръчка' }, { status: 409 })
  }

  // Insert as the buyer: the INSERT policy on public.reviews enforces reviewer and completed order.
  const { error } = await supabase.from('reviews').insert({
    order_id: orderId,
    shop_id: shopId,
    listing_id: listingId,
    reviewer_id: user.id,
    rating,
    comment: comment?.trim() || null,
  })

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  syncPublicShops() // the shop rating shown on public pages changed
  return NextResponse.json({ success: true })
}
