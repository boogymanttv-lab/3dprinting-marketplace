import { body, reply, str } from '@/lib/foundation/legal-api'
import { complaintError, complaintGate, complaintId } from '@/lib/foundation/order-complaints-api'
import { flushComplaintNotices } from '@/lib/foundation/order-complaints'

/** D51: the shop owner answers. false from the database (not the owner / already closed / concurrent change) = 404, no information leak. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const g = await complaintGate(); if ('res' in g) return g.res
  const id = await complaintId(params); const response = str((await body(request))?.response, 10, 3000)
  if (!id || !response) return reply({ error: 'invalid' }, 400)
  const { data, error } = await g.admin.rpc('order_complaint_respond', { p_id: id, p_actor: g.user.id, p_response: response })
  if (error) return complaintError(error.message)
  if (!data) return reply({ error: 'Not found' }, 404)
  await flushComplaintNotices(g.admin).catch(() => {})
  return reply({ ok: true })
}
