import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { sendStatusUpdate } from '@/lib/email'
import { NextResponse } from 'next/server'
import { ORDER_STATUS_LABELS, type OrderStatus } from '@/types'

const VALID_TRANSITIONS: Record<string, string[]> = {
  new:        ['accepted', 'cancelled'],
  accepted:   ['processing', 'cancelled'],
  processing: ['shipped', 'cancelled'],
  shipped:    ['completed'],
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await request.formData().catch(() => null)
  const newStatus = body?.get('status') as string
  const trackingNumber = body?.get('tracking_number') as string | null

  // Get order with buyer info
  const { data: order } = await supabase
    .from('orders')
    .select('*, shop:shops(name)')
    .eq('id', id)
    .maybeSingle()

  if (!order) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  // owner_id is not readable by browser roles: resolve the seller server-side
  const { data: ownerRow } = await createAdminClient().from('shops').select('owner_id').eq('id', order.shop_id).maybeSingle()
  if (!ownerRow || ownerRow.owner_id !== user.id) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const allowed = VALID_TRANSITIONS[order.status] ?? []
  if (!allowed.includes(newStatus)) return NextResponse.json({ error: 'Invalid transition' }, { status: 400 })

  const updateData: Record<string, unknown> = { status: newStatus }
  if (newStatus === 'completed') updateData.completed_at = new Date().toISOString()
  if (newStatus === 'shipped' && trackingNumber?.trim()) {
    updateData.tracking_number = trackingNumber.trim()
  }

  // Use admin client to bypass RLS — ownership already verified above
  const admin = createAdminClient()
  const { data: updated, error: updateError } = await admin
    .from('orders')
    .update(updateData)
    .eq('id', id).eq('status', order.status).select('id').maybeSingle()

  if (updateError) {
    console.error('[orders/status] DB update failed:', updateError)
    return NextResponse.json({ error: 'DB update failed', detail: updateError.message }, { status: 500 })
  }

  if (!updated) return NextResponse.json({ error: 'Статусът вече е променен. Обнови страницата.' }, { status: 409 })

  // Update shop total_sales when order is completed
  if (process.env.STRIPE_MODE !== 'sandbox' && newStatus === 'completed' && order.total_amount) {
    try {
      await admin.rpc('increment_shop_sales', {
        p_shop_id: order.shop_id,
        p_amount: order.total_amount,
      })
    } catch {
      // Function may not exist yet — silent fail, doesn't break the flow
      console.warn('[orders/status] increment_shop_sales RPC not found')
    }
  }

  // Send email to buyer
  const { data: buyer } = order.buyer_id
    ? await admin.from('profiles').select('full_name,email').eq('id', order.buyer_id).maybeSingle()
    : { data: null }
  if (buyer?.email) {
    try {
      await sendStatusUpdate(buyer.email, {
        buyerName: buyer.full_name ?? 'Клиент',
        listingTitle: order.listing_title,
        status: newStatus,
        statusLabel: ORDER_STATUS_LABELS[newStatus as OrderStatus] ?? newStatus,
        orderId: id,
        trackingNumber: newStatus === 'shipped' && trackingNumber ? trackingNumber : undefined,
      })
    } catch {
      // Email send failure shouldn't break the flow
    }
  }

  const referer = request.headers.get('referer') || '/dashboard/orders'
  return NextResponse.redirect(referer, { status: 303 })
}
