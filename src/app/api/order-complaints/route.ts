import { body, reply } from '@/lib/foundation/legal-api'
import { complaintError, complaintGate } from '@/lib/foundation/order-complaints-api'
import { flushComplaintNotices, parseSubmit } from '@/lib/foundation/order-complaints'

/** D51: the buyer files a complaint on THEIR order (the database checks the order belongs to the session user; one open complaint per order). */
export async function POST(request: Request) {
  const g = await complaintGate(); if ('res' in g) return g.res
  const p = parseSubmit(await body(request)); if (!p) return reply({ error: 'invalid' }, 400)
  const { data, error } = await g.admin.rpc('order_complaint_submit', { p_order: p.order, p_buyer: g.user.id, p_category: p.category, p_body: p.body })
  if (error) return complaintError(error.message)
  await flushComplaintNotices(g.admin).catch(() => {})
  return reply({ ok: true, id: data })
}
