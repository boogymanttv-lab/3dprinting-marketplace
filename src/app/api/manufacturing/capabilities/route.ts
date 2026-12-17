import { MfgHttpError, mfgContext, mfgResponse, must } from '@/lib/manufacturing/server'
import { AVAILABILITIES, MATERIALS, SERVICES, TECHNOLOGIES } from '@/lib/manufacturing/spec'

export const dynamic = 'force-dynamic'
const int = (v: unknown, min: number, max: number): number | null | undefined => {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v); return Number.isInteger(n) && n >= min && n <= max ? n : undefined
}
const subset = (v: unknown, allowed: readonly string[]): string[] | undefined => (Array.isArray(v) && v.every(x => typeof x === 'string' && allowed.includes(x)) ? [...new Set(v as string[])] : undefined)

async function myShop(admin: ReturnType<typeof import('@/lib/supabase/admin').createAdminClient>, userId: string) {
  const { data } = await admin.from('shops').select('id, is_active').eq('owner_id', userId).maybeSingle()
  if (!data || !data.is_active) throw new MfgHttpError(403, 'Нужен е активен магазин.')
  return data.id as string
}

export async function GET() {
  return mfgResponse(async () => {
    const { user, admin } = await mfgContext()
    const shopId = await myShop(admin, user.id)
    const { data } = await admin.from('shop_capabilities').select('*').eq('shop_id', shopId).maybeSingle()
    return { capabilities: data }
  })
}

/** Manufacturer capabilities of the caller's own shop. Everything is validated against fixed lists and ranges; nothing is derived or invented. */
export async function PUT(request: Request) {
  return mfgResponse(async () => {
    const { user, admin } = await mfgContext()
    const shopId = await myShop(admin, user.id)
    const b = await request.json().catch(() => null) as Record<string, unknown> | null
    if (!b) throw new MfgHttpError(400, 'Невалидна заявка.')
    const technologies = subset(b.technologies ?? [], TECHNOLOGIES); const materials = subset(b.materials ?? [], MATERIALS); const services = subset(b.services ?? [], SERVICES)
    const dims = ['max_x_mm', 'max_y_mm', 'max_z_mm'].map(k => int(b[k], 1, 5000))
    const capacity = int(b.capacity_per_week, 0, 100000); const lmin = int(b.lead_days_min, 0, 365); const lmax = int(b.lead_days_max, 0, 365)
    const availability = typeof b.availability === 'string' && (AVAILABILITIES as readonly string[]).includes(b.availability) ? b.availability : null
    if (!technologies || !materials || !services || dims.includes(undefined) || capacity === undefined || lmin === undefined || lmax === undefined || !availability) throw new MfgHttpError(400, 'Невалидни данни.')
    if (lmin !== null && lmax !== null && lmax < lmin) throw new MfgHttpError(400, 'Максималният срок не може да е по-малък от минималния.')
    const accepts = b.accepts_custom === true
    if (accepts && (!technologies.length || !materials.length)) throw new MfgHttpError(400, 'Избери поне една технология и един материал.')
    const note = typeof b.note === 'string' && b.note.trim() ? b.note.trim().slice(0, 500) : null
    must(await admin.from('shop_capabilities').upsert({
      shop_id: shopId, accepts_custom: accepts, technologies, materials, services, max_x_mm: dims[0], max_y_mm: dims[1], max_z_mm: dims[2], capacity_per_week: capacity,
      availability, lead_days_min: lmin, lead_days_max: lmax, note, updated_at: new Date().toISOString(),
    }, { onConflict: 'shop_id' }).select('shop_id'))
    return { ok: true }
  })
}
