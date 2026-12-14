import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { orderUuid } from '@/lib/order-display'

export async function POST(request: Request) {
  const body = await request.formData().catch(() => null)
  const id = body?.get('order')
  const audience = body?.get('audience')
  if (typeof id !== 'string' || !orderUuid.test(id) || (audience !== 'buyer' && audience !== 'seller')) {
    return NextResponse.json({ error: 'Невалидно известие.' }, { status: 400 })
  }
  const db = await createClient()
  const { data: { user } } = await db.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Необходим е вход.' }, { status: 401 })
  const { data, error } = await db.from('order_notifications').update({ read_at: new Date().toISOString() })
    .eq('order_id', id).eq('recipient_id',user.id).eq('audience',audience).select('order_id').maybeSingle()
  if (error || !data) return NextResponse.json({ error: 'Известието липсва.' }, { status: 404 })
  const path = audience === 'buyer' ? '/dashboard/my-orders' : '/dashboard/orders'
  return new NextResponse(null, {
    status:303, headers:{ Location: path + '?order=' + id + '#order-' + id },
  })
}
