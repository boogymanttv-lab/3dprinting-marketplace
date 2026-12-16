import { NextResponse } from 'next/server'
import { getCurrentUserAndRole, hasMinRole } from '@/lib/admin-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { recordAudit } from '@/lib/foundation/audit'
import { documentsWithLines } from '@/lib/billing/finance-views'
import { accountingCsv } from '@/lib/billing/invoice-format'

export const dynamic = 'force-dynamic'
/** T7 (admin): accounting CSV of all documents, optional ?from=YYYY-MM-DD&to=YYYY-MM-DD. Admin only; every export is audited. */
export async function GET(request: Request) {
  const { user, role } = await getCurrentUserAndRole()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasMinRole(role, 'super_admin')) {
    await recordAudit({ actorId: user.id, actorRole: role, action: 'admin.export.billing', entityType: 'billing', outcome: 'denied' })
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }
  const url = new URL(request.url), date = /^\d{4}-\d{2}-\d{2}$/
  const from = url.searchParams.get('from') ?? undefined, to = url.searchParams.get('to') ?? undefined
  if ((from && !date.test(from)) || (to && !date.test(to))) return NextResponse.json({ error: 'Invalid' }, { status: 400 })
  try {
    const docs = await documentsWithLines(createAdminClient(), { from, to })
    await recordAudit({ actorId: user.id, actorRole: role, action: 'admin.export.billing', entityType: 'billing', metadata: { documents: docs.length } })
    return new NextResponse(accountingCsv(docs), { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="billing.csv"', 'cache-control': 'no-store' } })
  } catch { return NextResponse.json({ error: 'Unavailable' }, { status: 503 }) }
}
