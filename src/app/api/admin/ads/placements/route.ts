import { NextResponse } from 'next/server'
import { getCurrentUserAndRole } from '@/lib/admin-auth'
import { createAdminClient } from '@/lib/supabase/admin'

export const dynamic = 'force-dynamic'
const int = (v: unknown, min: number, max: number) => Number.isInteger(v) && (v as number) >= min && (v as number) <= max

// Pricing and inventory (super administrator only). Prices are EUR cents per day. A price becomes visible to sellers only when `price_published` is true
// and sales are switched on in the settings; nothing here is a final price until the owner approves it.
export async function PATCH(request: Request) {
  const { user, role } = await getCurrentUserAndRole()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (role !== 'super_admin') return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const body = await request.json().catch(() => null) as Record<string, unknown> | null
  if (!body) return NextResponse.json({ error: 'Невалидна заявка.' }, { status: 400 })
  const admin = createAdminClient()
  const now = new Date().toISOString()

  if (body.settings && typeof body.settings === 'object') {
    const s = body.settings as Record<string, unknown>, patch: Record<string, unknown> = { updated_at: now }
    if (typeof s.sales_enabled === 'boolean') patch.sales_enabled = s.sales_enabled
    if (s.max_ahead_days !== undefined) { if (!int(s.max_ahead_days, 1, 365)) return NextResponse.json({ error: 'Невалиден срок напред.' }, { status: 400 }); patch.max_ahead_days = s.max_ahead_days }
    if (s.max_open_per_owner !== undefined) { if (!int(s.max_open_per_owner, 1, 100)) return NextResponse.json({ error: 'Невалиден лимит.' }, { status: 400 }); patch.max_open_per_owner = s.max_open_per_owner }
    const { error } = await admin.from('ad_settings').update(patch).eq('singleton', true)
    return error ? NextResponse.json({ error: 'Не беше записано.' }, { status: 400 }) : NextResponse.json({ success: true })
  }

  if (typeof body.key !== 'string' || !/^[a-z_]{3,40}$/.test(body.key)) return NextResponse.json({ error: 'Невалидна позиция.' }, { status: 400 })
  const patch: Record<string, unknown> = { updated_at: now }
  if (typeof body.enabled === 'boolean') patch.enabled = body.enabled
  if (body.capacity !== undefined) { if (!int(body.capacity, 1, 50)) return NextResponse.json({ error: 'Капацитетът е 1–50.' }, { status: 400 }); patch.capacity = body.capacity }
  if (body.min_days !== undefined) { if (!int(body.min_days, 1, 90)) return NextResponse.json({ error: 'Минимум 1–90 дни.' }, { status: 400 }); patch.min_days = body.min_days }
  if (body.max_days !== undefined) { if (!int(body.max_days, 1, 365)) return NextResponse.json({ error: 'Максимум 1–365 дни.' }, { status: 400 }); patch.max_days = body.max_days }
  if (body.price_per_day_cents !== undefined) {
    if (body.price_per_day_cents !== null && !int(body.price_per_day_cents, 1, 1_000_000)) return NextResponse.json({ error: 'Цената е между 0,01 и 10 000,00 EUR на ден.' }, { status: 400 })
    patch.price_per_day_cents = body.price_per_day_cents
    if (body.price_per_day_cents === null) patch.price_published = false
  }
  if (typeof body.price_published === 'boolean') patch.price_published = body.price_published
  const { error } = await admin.from('ad_placements').update(patch).eq('key', body.key)
  // price_published without a price violates a CHECK in the database; a lowered capacity never removes already paid campaigns
  return error ? NextResponse.json({ error: 'Не беше записано (за публикуване е нужна цена).' }, { status: 400 }) : NextResponse.json({ success: true })
}
