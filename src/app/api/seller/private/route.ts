import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'

const FIELDS = { legal_name: 200, legal_address: 400, tin: 40, contact_email: 200 } as const
/** The owner's private details (never shown publicly). RLS limits the row to the owner's shop. */
export async function PUT(request: Request) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const body = await request.json().catch(() => null) as Record<string, unknown> | null
  if (!body) return NextResponse.json({ error: 'Invalid' }, { status: 400 })
  const row: Record<string, string | null> = {}
  for (const [k, max] of Object.entries(FIELDS)) {
    const v = body[k] == null ? '' : body[k]
    if (typeof v !== 'string' || v.trim().length > max) return NextResponse.json({ error: 'Invalid' }, { status: 400 })
    row[k] = v.trim() || null
  }
  if (row.contact_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row.contact_email)) return NextResponse.json({ error: 'Invalid' }, { status: 400 })
  const { data: shop } = await supabase.from('my_shop').select('id').eq('owner_id', user.id).maybeSingle()
  if (!shop) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const { error } = await supabase.from('shop_private').upsert({ shop_id: shop.id, ...row, updated_at: new Date().toISOString() })
  if (error) return NextResponse.json({ error: 'Unavailable' }, { status: 503 })
  return NextResponse.json({ ok: true })
}
