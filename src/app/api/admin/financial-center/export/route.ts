import { getCurrentUserAndRole, hasMinRole } from '@/lib/admin-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { financialCenterData } from '@/lib/billing/financial-center-data'
import { periodRange, periods, revenueKinds, revenueLabels, summarize } from '@/lib/billing/financial-center'

export const dynamic = 'force-dynamic'
const cell = (v: unknown) => {
  let text = String(v ?? '')
  if (/^[\s]*[=+@-]/.test(text)) text = "'" + text
  return '"' + text.replace(/"/g, '""') + '"'
}
export async function GET(request: Request) {
  const { user, role } = await getCurrentUserAndRole()
  if (!user || !hasMinRole(role, 'super_admin')) return new Response('Forbidden', { status: 403 })
  const p = new URL(request.url).searchParams
  const period = periods.find(v => v === p.get('period')) ?? 'month'
  try {
    const range = periodRange(period, new Date(), p.get('from') ?? undefined, p.get('to') ?? undefined)
    const data = await financialCenterData(createAdminClient()), s = summarize(data.rows, range, data.expenses)
    const section = p.get('section')
    const kind = revenueKinds.find(k => k === section) ?? revenueKinds.find(k => k === p.get('kind')), search = (p.get('q') ?? '').trim().toLocaleLowerCase('bg-BG')
    const rows = s.rows.filter(r => (!kind || r.kind === kind) && (section !== 'reconciliation' || r.reconcile) &&
      (section !== 'expenses' || (r.refund ?? 0) > 0) &&
      (!search || (r.customer + ' ' + r.service + ' ' + r.status).toLocaleLowerCase('bg-BG').includes(search)))
    const csv = [
      ['Дата','Направление','Клиент / магазин','Услуга','Брутно EUR','Възстановено EUR','Stripe такса EUR','Действителен разход EUR','Резерв EUR','GMV EUR','Статус','Сверяване'],
      ...rows.map(r => [r.at,revenueLabels[r.kind],r.customer,r.service,r.gross/100,r.refund == null ? '' : r.refund/100,
        r.stripeFee == null ? '' : r.stripeFee/100,r.actualCost == null ? '' : r.actualCost/100,
        r.reserved == null ? '' : r.reserved/100,r.gmv == null ? '' : r.gmv/100,r.status,r.reconcile ? 'Очаква' : 'Записано']),
    ].map(row => row.map(cell).join(',')).join('\r\n')
    return new Response('\uFEFF' + csv, { headers:{ 'Content-Type':'text/csv; charset=utf-8', 'Content-Disposition':'attachment; filename="financial-center.csv"', 'Cache-Control':'private, no-store' } })
  } catch { return new Response('Financial data unavailable', { status:503 }) }
}
