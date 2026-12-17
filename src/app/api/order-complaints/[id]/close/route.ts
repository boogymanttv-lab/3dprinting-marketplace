import { body, reply, str } from '@/lib/foundation/legal-api'
import { complaintError, complaintGate, complaintId } from '@/lib/foundation/order-complaints-api'
import { flushComplaintNotices } from '@/lib/foundation/order-complaints'

/** D51: the buyer marks their complaint as resolved (closed). Only the buyer; works in every open state. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const g = await complaintGate(); if ('res' in g) return g.res
  const id = await complaintId(params); const raw = (await body(request))?.note; const note = raw == null || raw === '' ? '' : str(raw, 0, 1000)
  if (!id || note === null) return reply({ error: 'invalid' }, 400)
  const { data, error } = await g.admin.rpc('order_complaint_close', { p_id: id, p_buyer: g.user.id, p_note: note })
  if (error) return complaintError(error.message)
  if (!data) return reply({ error: 'Not found' }, 404)
  await flushComplaintNotices(g.admin).catch(() => {})
  return reply({ ok: true })
}
