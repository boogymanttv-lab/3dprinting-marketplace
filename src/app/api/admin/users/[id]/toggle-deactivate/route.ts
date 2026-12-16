import { NextResponse } from 'next/server'
import { getCurrentUserAndRole, hasMinRole } from '@/lib/admin-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { syncPublicListings } from '@/lib/cache-sync'

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { user, role } = await getCurrentUserAndRole()

  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasMinRole(role, 'operator')) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  if (id === user.id) return NextResponse.json({ error: 'Не можеш да деактивираш себе си оттук.' }, { status: 400 })

  const { data: deactivated, error } = await createAdminClient().rpc('change_account_lifecycle', {
    p_actor: user.id, p_target: id, p_action: 'admin-toggle',
  })
  if (error?.code === '42501') return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  if (error) return NextResponse.json({ error: 'Временно не можем да променим акаунта.' }, { status: 503 })
  syncPublicListings() // the seller's shop and listings leave (or return to) the public pages
  return NextResponse.json({ success: true, deactivated })
}
