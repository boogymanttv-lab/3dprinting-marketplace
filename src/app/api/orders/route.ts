import { createHash } from 'node:crypto'
import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { sendOrderConfirmation } from '@/lib/email'
import { NextResponse } from 'next/server'
import { syncPublicListings } from '@/lib/cache-sync'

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

  const body = await request.json().catch(() => null)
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
      requested.some(i => typeof i?.listing_id !== 'string' || !Number.isSafeInteger(i.quantity) ||
        i.quantity < 1 || i.quantity > 999999)) return invalid()
  const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
  if (typeof body.attempt !== 'string' || !uuid.test(body.attempt)) return invalid()
  const ids = requested.map(i => i.listing_id.toLowerCase())
  if (ids.some(id => !uuid.test(id))) return invalid()
  if (new Set(ids).size !== ids.length) return invalid()
  const phone = typeof body.buyer_phone === 'string' ? body.buyer_phone.trim() : ''
  const delivery = body.shipping_address
  const address = typeof delivery?.address === 'string' ? delivery.address.trim() : ''
  if (phone.replace(/[\s()-]/g, '').length < 6 || phone.length > 60) return invalid()
  if (body.payment_method === 'cod' && (!['office', 'address'].includes(delivery?.delivery_type) ||
      !['econt', 'speedy', 'pigeon'].includes(delivery?.courier) || !address || address.length > 500)) return invalid()
  const shipping = body.payment_method === 'cod'
    ? { delivery_type: delivery.delivery_type, courier: delivery.courier, address }
    : { delivery_type: 'in_person' }
  const hashItems = requested.map(i => [i.listing_id.toLowerCase(), i.quantity] as const)
    .sort(([a],[b]) => a.localeCompare(b))
  const requestHash = createHash('sha256').update(JSON.stringify([
    hashItems, body.shop_id ?? null, body.payment_method, phone, shipping, !!body.needs_invoice,
  ])).digest('hex')
  const writer = createAdminClient()
  const sandbox = process.env.STRIPE_MODE === 'sandbox'
  const prior = sandbox
    ? await writer.from('orders').select('order_id:id,request_hash:offline_request_hash')
      .eq('buyer_id', user.id).eq('offline_attempt', body.attempt).maybeSingle()
    : await writer.from('offline_order_receipts').select('order_id,request_hash')
      .eq('buyer_id', user.id).eq('attempt', body.attempt).maybeSingle()
  if (prior.error) return NextResponse.json({ error: 'Не успяхме да проверим поръчката. Опитай отново.' }, { status: 503 })
  if (prior.data) {
    if (prior.data.request_hash !== requestHash) return invalid()
    return NextResponse.json({ order: { id: prior.data.order_id } })
  }
  const stockError = () => NextResponse.json({ error: 'Наличността или цената се промени. Провери артикулите в този магазин.' }, { status: 409 })
  const { data: listings, error: lookupError } = await supabase.from('listings')
    .select('id,title,price,currency,images,quantity,shop_id,is_request_order').eq('is_active', true).in('id', ids)
  if (lookupError) return NextResponse.json({ error: 'Временно не можем да проверим наличността.' }, { status: 503 })
  if (!listings || listings.length !== ids.length) return stockError()
  const shopId = listings[0].shop_id
  if (body.shop_id && body.shop_id !== shopId) return invalid()
  const { data: seller } = await supabase.from('shops').select('owner_id')
    .eq('id', shopId).eq('is_active', true).maybeSingle()
  if (!seller || seller.owner_id === user.id) return invalid()
  const items: IncomingItem[] = []
  for (const i of requested) {
    const row = listings.find(l => l.id === i.listing_id.toLowerCase())
    if (!row || row.shop_id !== shopId || row.currency?.toUpperCase() !== 'EUR') return invalid()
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
  if (!Number.isFinite(totalAmount) || totalAmount <= 0 || totalAmount > 99999999.99) return invalid()
  const first = items[0]
  const summaryTitle = items.length > 1 ? `${first.title} + още ${items.length - 1}` : first.title

  const args = {
    p_attempt: body.attempt,
    p_hash: requestHash,
    p_order: {
      shop_id: shopId,
      buyer_id: user.id,
      listing_id: first.listing_id,
      listing_title: summaryTitle,
      listing_price: first.price,
      listing_image: first.image,
      quantity: totalQuantity,
      total_amount: totalAmount,
      payment_method: body.payment_method,
      buyer_phone: phone,
      shipping_address: shipping,
      needs_invoice: !!body.needs_invoice,
    },
    p_items: items.map(i => ({
      listing_id: i.listing_id, listing_title: i.title, listing_price: i.price,
      listing_image: i.image, quantity: i.quantity,
    })),
  }
  const { data: order, error } = sandbox
    ? await writer.rpc('create_offline_order_once', args).single<{ id: string }>()
    : await writer.rpc('place_verified_offline_order', args).single<{ order_id: string; created: boolean }>()

  if (error?.code === 'P0001') return stockError()
  if (error?.code === '22023') return invalid()
  if (error || !order) return NextResponse.json({
    error: 'Не получихме потвърждение за поръчката. Повтори опита със същите артикули.',
  }, { status: 503 })

  if ('id' in order) return NextResponse.json({ order: { id: order.id } })
  const orderId = order.order_id
  if (!order.created) return NextResponse.json({ order: { id: orderId } })
  // Fetch buyer + seller emails for notifications
  const [{ data: buyer }, { data: shop }] = await Promise.all([
    writer.from('profiles').select('full_name, email').eq('id', user.id).single(),
    writer.from('shops')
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
        orderId,
      })
    } catch {
      // Email failure shouldn't break the order
    }
  }

  syncPublicListings() // stock changed
  return NextResponse.json({ order: { id: orderId } })
}
