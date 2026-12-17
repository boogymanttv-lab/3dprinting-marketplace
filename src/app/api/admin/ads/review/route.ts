import { NextResponse } from 'next/server'
import { getCurrentUserAndRole, hasMinRole } from '@/lib/admin-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { adErrorResponse } from '@/lib/ads'

export const dynamic = 'force-dynamic'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// Moderation and operations on SELLER campaigns (operator and above): approve / reject a submission, pause / resume / end a paid campaign, confirm a manual refund.
// Every change is written to the campaign history by the database function; none of these can activate an unpaid campaign (CHECK ad_campaigns_owner_paid).
export async function POST(request: Request) {
  const { user, role } = await getCurrentUserAndRole()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasMinRole(role, 'operator')) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const body = await request.json().catch(() => null) as { id?: unknown; action?: unknown; note?: unknown } | null
  if (!body || typeof body.id !== 'string' || !UUID.test(body.id) || typeof body.action !== 'string') return NextResponse.json({ error: 'Невалидна заявка.' }, { status: 400 })
  const note = typeof body.note === 'string' ? body.note.slice(0, 500) : null
  const admin = createAdminClient()
  const res = body.action === 'approve' || body.action === 'reject'
    ? await admin.rpc('ad_campaign_review', { p_id: body.id, p_admin: user.id, p_decision: body.action, p_note: note })
    : ['pause', 'resume', 'end', 'refund_done'].includes(body.action)
      ? await admin.rpc('ad_campaign_admin_action', { p_id: body.id, p_admin: user.id, p_action: body.action, p_note: note })
      : null
  if (!res) return NextResponse.json({ error: 'Невалидно действие.' }, { status: 400 })
  if (res.error) { const m = adErrorResponse(res.error.message); return NextResponse.json({ error: m.error }, { status: m.status }) }
  return NextResponse.json({ success: true })
}
