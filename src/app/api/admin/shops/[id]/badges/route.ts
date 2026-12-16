import { NextResponse } from 'next/server'
import { getCurrentUserAndRole, hasMinRole } from '@/lib/admin-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { syncPublicShops } from '@/lib/cache-sync'

// Operators and super admins grant or withdraw the "Проверен" / "Топ" badges. The database trigger
// (migration 021) rejects the same change from any non-service role, so owners can never self-assign.
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { user, role } = await getCurrentUserAndRole()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasMinRole(role, 'operator')) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const body = await request.json().catch(() => null) as { badge?: string; value?: boolean } | null
  if (!body || (body.badge !== 'verified' && body.badge !== 'top') || typeof body.value !== 'boolean') {
    return NextResponse.json({ error: 'Невалидна заявка.' }, { status: 400 })
  }
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'Невалиден магазин.' }, { status: 400 })

  const column = body.badge === 'top' ? 'top_at' : 'verified_at'
  const admin = createAdminClient()
  const { data, error } = await admin.from('shops').update({ [column]: body.value ? new Date().toISOString() : null }).eq('id', id).select('id').maybeSingle()
  if (error) return NextResponse.json({ error: 'Баджът не беше записан.' }, { status: 500 })
  if (!data) return NextResponse.json({ error: 'Магазинът не е намерен.' }, { status: 404 })
  syncPublicShops() // badges are shown on public shop and listing pages
  return NextResponse.json({ success: true })
}
