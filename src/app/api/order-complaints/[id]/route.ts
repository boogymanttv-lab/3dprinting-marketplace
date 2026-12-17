import { reply } from '@/lib/foundation/legal-api'
import { complaintGate, complaintId } from '@/lib/foundation/order-complaints-api'

/** D51: read one complaint with its history and evidence list. Only the buyer, the shop owner or staff; anyone else gets the same 404 as for a missing id. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const g = await complaintGate(); if ('res' in g) return g.res
  const id = await complaintId(params); if (!id) return reply({ error: 'Not found' }, 404)
  const { data, error } = await g.admin.rpc('order_complaint_view', { p_id: id, p_user: g.user.id, p_staff: g.staff })
  if (error || !data) return reply({ error: 'Not found' }, 404)
  return reply(data as object)
}
