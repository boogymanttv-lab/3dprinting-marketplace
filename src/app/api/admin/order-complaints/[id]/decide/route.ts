import { body, reply, str } from '@/lib/foundation/legal-api'
import { complaintError, complaintGate, complaintId } from '@/lib/foundation/order-complaints-api'
import { flushComplaintNotices } from '@/lib/foundation/order-complaints'

/** D51: an operator/admin records a decision on an ESCALATED complaint (optionally closing it). The database audits the action with the staff role. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const g = await complaintGate(); if ('res' in g) return g.res
  if (!g.staff) return reply({ error: 'Forbidden' }, 403)
  const id = await complaintId(params); const b = await body(request); const response = str(b?.response, 10, 3000)
  if (!id || !response) return reply({ error: 'invalid' }, 400)
  const { data, error } = await g.admin.rpc('order_complaint_admin_decide', { p_id: id, p_actor: g.user.id, p_role: g.role, p_response: response, p_close: b?.close === true })
  if (error) return complaintError(error.message)
  if (!data) return reply({ error: 'Not found' }, 404)
  await flushComplaintNotices(g.admin).catch(() => {})
  return reply({ ok: true })
}
