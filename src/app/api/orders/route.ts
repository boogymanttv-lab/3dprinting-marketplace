import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { sendOrderConfirmation } from '@/lib/email'
import { NextResponse } from 'next/server'

interface IncomingItem {
  listing_id: string
  title: string
  price: number
  image: string | null
  quantity: number
}

export async function POST(request: Request) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await request.json()
  if (body?.payment_method !== 'cod' && body?.payment_method !== 'in_person') {
    return NextResponse.json({ error: 'Невалиден начин на плащане.' }, { status: 400 })
  }

  // Поддържа две форми: единичен артикул (стар/"Купи сега" flow) или
  // масив от артикули от 1 магазин (количка) — обединени в 1 поръчка.
  const requested: IncomingItem[] = Array.isArray(body.items) && body.items.length > 0
    ? body.items
    : [{
        listing_id: body.listing_id,
        title: body.listing_title,
        price: body.listing_price,
        image: body.listing_image ?? null,
        quantity: body.quantity ?? 1,
      }]

  const invalid = () => NextResponse.json({ error: 'Невалидна поръчка.' }, { status: 400 })
  if (!requested.length || requested.length > 100 ||
      requested.some(i => typeof i?.listing_id !== 'string' || !Number.isSafeInteger(i.quantity) || i.quantity < 1)) return invalid()
  const ids = requested.map(i => i.listing_id)
  if (new Set(ids).size !== ids.length) return invalid()
  const { data: listings, error: lookupError } = await supabase.from('listings')
    .select('id,title,price,currency,images,quantity,shop_id,is_request_order').eq('is_active', true).in('id', ids)
  if (lookupError || !listings || listings.length !== ids.length) return invalid()
  const shopId = listings[0].shop_id
  const { data: seller } = await supabase.from('shops').select('owner_id')
    .eq('id', shopId).eq('is_active', true).maybeSingle()
  if (!seller || seller.owner_id === user.id) return invalid()
  const items: IncomingItem[] = []
  for (const i of requested) {
    const row = listings.find(l => l.id === i.listing_id)
    if (!row || row.shop_id !== shopId || row.currency?.toUpperCase() !== 'EUR' || i.quantity > row.quantity) return invalid()
    if (row.is_request_order) {
      const { data } = await supabase.from('request_offers').select('id,requests!request_id!inner(buyer_id)')
        .eq('listing_id', row.id).eq('shop_id', shopId).eq('status', 'accepted')
        .eq('requests.buyer_id', user.id).maybeSingle()
      if (!data) return invalid()
    }
    items.push({ listing_id: row.id, title: row.title, price: row.price, image: row.images?.[0] ?? null, quantity: i.quantity })
  }

  const totalQuantity = items.reduce((s, i) => s + i.quantity, 0)
  const totalAmount = items.reduce((s, i) => s + Math.round(i.price * 100) * i.quantity, 0) / 100
  const first = items[0]
  const summaryTitle = items.length > 1 ? `${first.title} + още ${items.length - 1}` : first.title

  const writer = createAdminClient()
  const { data: order, error } = await writer
    .from('orders')
    .insert({
      shop_id: shopId,
      buyer_id: user.id,
      listing_id: first.listing_id,
      listing_title: summaryTitle,
      listing_price: first.price,
      listing_image: first.image,
      quantity: totalQuantity,
      total_amount: totalAmount,
      payment_method: body.payment_method,
      buyer_phone: body.buyer_phone ?? null,
      shipping_address: body.shipping_address ?? null,
      needs_invoice: !!body.needs_invoice,
      status: 'new',
    })
    .select()
    .single()

  if (error) return NextResponse.json({ error: error.message }, { status: 400 })

  // Line items
  const { error: itemsError } = await writer.from('order_items').insert(
    items.map(i => ({
      order_id: order.id,
      listing_id: i.listing_id,
      listing_title: i.title,
      listing_price: i.price,
      listing_image: i.image,
      quantity: i.quantity,
    }))
  )
  if (itemsError) console.error('[api/orders] order_items insert failed:', itemsError)

  // Fetch buyer + seller emails for notifications
  const [{ data: buyer }, { data: shop }] = await Promise.all([
    supabase.from('profiles').select('full_name, email').eq('id', user.id).single(),
    supabase.from('shops')
      .select('name, owner:profiles(email, full_name)')
      .eq('id', shopId)
      .single(),
  ])

  const sellerEmail = (shop?.owner as { email?: string } | null)?.email
  if (buyer?.email && sellerEmail) {
    try {
      await sendOrderConfirmation(buyer.email, sellerEmail, {
        buyerName: buyer.full_name ?? 'Клиент',
        shopName: shop?.name ?? '',
        listingTitle: summaryTitle,
        items: items.map(i => ({ title: i.title, quantity: i.quantity, price: i.price })),
        total: totalAmount,
        orderId: order.id,
      })
    } catch {
      // Email failure shouldn't break the order
    }
  }

  return NextResponse.json({ order })
}
