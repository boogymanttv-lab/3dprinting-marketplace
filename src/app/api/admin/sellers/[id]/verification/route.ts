import { NextResponse } from 'next/server'
import { getCurrentUserAndRole, hasMinRole } from '@/lib/admin-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { recordAudit } from '@/lib/foundation/audit'
import { VERIFICATION_STATUSES } from '@/lib/foundation/seller'

/** Operator+ sets a seller's verification status. The change is audited in the same transaction (seller_set_verification). */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { user, role } = await getCurrentUserAndRole()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasMinRole(role, 'operator')) {
    await recordAudit({ actorId: user.id, actorRole: role, action: 'seller.verification', entityType: 'shop', entityId: id, outcome: 'denied' })
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }
  const body = await request.json().catch(() => null) as { status?: string; reason?: string } | null
  if (!/^[0-9a-f-]{36}$/i.test(id) || !body || !(VERIFICATION_STATUSES as readonly string[]).includes(body.status ?? '')
    || (body.reason != null && (typeof body.reason !== 'string' || body.reason.length > 500))) return NextResponse.json({ error: 'Invalid' }, { status: 400 })
  const admin = createAdminClient()
  if (body.status === 'confirmed') {
    const { data: seller } = await admin.from('seller_profiles').select('seller_type,declared_at').eq('shop_id', id).maybeSingle()
    if (!seller?.declared_at || seller.seller_type === 'unset') return NextResponse.json({ error: 'Declaration required' }, { status: 409 })
  }
  const { error } = await admin.rpc('seller_set_verification', { p_shop: id, p_status: body.status, p_reason: body.reason ?? '', p_actor: user.id, p_role: role })
  if (error) return NextResponse.json({ error: /unknown_shop/.test(error.message) ? 'Not found' : 'Unavailable' }, { status: /unknown_shop/.test(error.message) ? 404 : 503 })
  return NextResponse.json({ ok: true })
}
