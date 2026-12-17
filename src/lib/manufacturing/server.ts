import { NextResponse } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { manufacturingEnabled, mfgErrorResponse } from './spec'
import { matchShops, type MatchRequest, type MatchShop } from './matching'

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export class MfgHttpError extends Error { constructor(public status: number, message: string) { super(message) } }
const noStore = { 'Cache-Control': 'no-store' }

/** Every manufacturing API starts here: 404 while the flag is off, 401 without a session. Writes then go through service-role functions that re-check ownership in SQL. */
export async function mfgContext() {
  if (!manufacturingEnabled()) throw new MfgHttpError(404, 'Not found')
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new MfgHttpError(401, 'Необходим е вход.')
  return { user, supabase, admin: createAdminClient() }
}

export async function mfgResponse(action: () => Promise<object>, status = 200) {
  try { return NextResponse.json(await action(), { status, headers: noStore }) } catch (error) {
    if (error instanceof MfgHttpError) return NextResponse.json({ error: error.message }, { status: error.status, headers: noStore })
    const e = error as { message?: string }
    const mapped = mfgErrorResponse(e?.message)
    if (mapped.status >= 500) console.error('[manufacturing]', String(e?.message ?? error).slice(0, 200))
    return NextResponse.json({ error: mapped.error }, { status: mapped.status, headers: noStore })
  }
}

export function must<T>(result: { data: T; error: { message: string } | null }): T {
  if (result.error) throw new Error(result.error.message)
  return result.data
}

/** Loads open-for-custom-work shops and ranks them for one request; stores the result ONCE (primary key request+shop), so re-running never duplicates matches or notifications. */
export async function runMatching(admin: SupabaseClient, requestId: string): Promise<number> {
  const { data: r } = await admin.from('requests').select('id, buyer_id, status, technology, material, finishing, needs_modeling, size_x_mm, size_y_mm, size_z_mm, quantity, city, delivery, deadline').eq('id', requestId).maybeSingle()
  if (!r || r.status !== 'open') return 0
  const { data: caps } = await admin.from('shop_capabilities').select('*').eq('accepts_custom', true).eq('admin_disabled', false).neq('availability', 'unavailable').limit(2000)
  const ids = (caps ?? []).map(c => c.shop_id)
  if (!ids.length) return 0
  const { data: shops } = await admin.from('shops').select('id, owner_id, city, rating, review_count, is_active').in('id', ids).eq('is_active', true)
  const byId = new Map((shops ?? []).map(s => [s.id as string, s]))
  const candidates: MatchShop[] = (caps ?? []).flatMap(c => {
    const s = byId.get(c.shop_id); if (!s || s.owner_id === r.buyer_id) return []
    return [{ shop_id: c.shop_id, is_active: true, city: s.city, rating: s.rating == null ? null : Number(s.rating), review_count: s.review_count ?? 0, accepts_custom: c.accepts_custom, admin_disabled: c.admin_disabled,
      technologies: c.technologies, materials: c.materials, services: c.services, max_x_mm: c.max_x_mm, max_y_mm: c.max_y_mm, max_z_mm: c.max_z_mm, capacity_per_week: c.capacity_per_week,
      availability: c.availability, lead_days_min: c.lead_days_min, lead_days_max: c.lead_days_max }]
  })
  const req: MatchRequest = { technology: r.technology, material: r.material, finishing: r.finishing ?? [], needs_modeling: r.needs_modeling, size_x_mm: r.size_x_mm == null ? null : Number(r.size_x_mm), size_y_mm: r.size_y_mm == null ? null : Number(r.size_y_mm),
    size_z_mm: r.size_z_mm == null ? null : Number(r.size_z_mm), quantity: r.quantity ?? 1, city: r.city, delivery: r.delivery, deadline: r.deadline }
  const ranked = matchShops(req, candidates)
  if (ranked.length) {
    const ins = await admin.from('request_matches').upsert(ranked.map(m => ({ request_id: requestId, shop_id: m.shop_id, score: m.score, reasons: m.reasons, warnings: m.warnings })), { onConflict: 'request_id,shop_id', ignoreDuplicates: true })
    if (ins.error) throw new Error('matches')
  }
  await admin.from('request_ops').update({ matched_at: new Date().toISOString() }).eq('request_id', requestId)
  return ranked.length
}

/** A user may open a request's private file when they are the buyer, a shop that was matched or already offered, or staff. */
export async function canReadRequestFiles(admin: SupabaseClient, userId: string, requestId: string, isStaff = false): Promise<boolean> {
  if (isStaff) return true
  const { data: r } = await admin.from('requests').select('buyer_id').eq('id', requestId).maybeSingle()
  if (!r) return false
  if (r.buyer_id === userId) return true
  const { data: shop } = await admin.from('shops').select('id').eq('owner_id', userId).eq('is_active', true).maybeSingle()
  if (!shop) return false
  const [m, o] = await Promise.all([
    admin.from('request_matches').select('shop_id').eq('request_id', requestId).eq('shop_id', shop.id).maybeSingle(),
    admin.from('request_offers').select('id').eq('request_id', requestId).eq('shop_id', shop.id).maybeSingle(),
  ])
  return !!(m.data || o.data)
}
