import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { adErrorResponse, adsEnabled } from '@/lib/ads'

/** 005J: shared server helpers of the seller advertising API. Everything runs with the service role AFTER the session and the shop ownership were checked here. */
export class AdHttpError extends Error { constructor(public status: number, message: string) { super(message) } }

export async function sellerContext() {
  if (!adsEnabled()) throw new AdHttpError(404, 'Not found')
  const { data: { user } } = await (await createClient()).auth.getUser()
  if (!user) throw new AdHttpError(401, 'Необходим е вход.')
  const admin = createAdminClient()
  const { data: shop } = await admin.from('shops').select('id, name, slug, is_active').eq('owner_id', user.id).maybeSingle()
  if (!shop || !shop.is_active) throw new AdHttpError(403, 'Нужен е активен магазин, за да рекламираш.')
  return { user, shop, admin }
}

export async function adResponse(action: () => Promise<object>) {
  try { return NextResponse.json(await action(), { headers: { 'Cache-Control': 'no-store' } }) } catch (error) {
    if (error instanceof AdHttpError) return NextResponse.json({ error: error.message }, { status: error.status, headers: { 'Cache-Control': 'no-store' } })
    const e = error as { message?: string; status?: number; error?: string }
    const mapped = adErrorResponse(e?.message)
    if (mapped.status >= 500) console.error('[ads]', String(e?.message ?? error).slice(0, 200))
    return NextResponse.json({ error: mapped.error }, { status: mapped.status, headers: { 'Cache-Control': 'no-store' } })
  }
}

/** Throws the database error so adResponse maps it (PostgREST puts the raised message in `message`). */
export function must<T>(result: { data: T; error: { message: string } | null }): T {
  if (result.error) throw new Error(result.error.message)
  return result.data
}
