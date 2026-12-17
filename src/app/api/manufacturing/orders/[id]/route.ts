import { MfgHttpError, UUID, mfgContext, mfgResponse, must } from '@/lib/manufacturing/server'
import { STAGES, STAGE_LABELS, type Stage } from '@/lib/manufacturing/spec'
import { POST as setOrderStatus } from '@/app/api/orders/[id]/status/route'

export const dynamic = 'force-dynamic'
export const maxDuration = 30
const PATH = ['accepted', 'processing', 'shipped', 'completed']

/** Production stages of a custom order (seller only).
 *  - action "open": creates the production record (once per order and offer) for an accepted order that came from an accepted offer;
 *  - action "stage": moves forward only. The order STATUS stays the single source of truth for the buyer notifications, so a stage that implies a status change drives the EXISTING
 *    status route (accepted → processing → shipped → completed), which keeps its own validation, emails and history. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return mfgResponse(async () => {
    const { id } = await params
    if (!UUID.test(id)) throw new MfgHttpError(404, 'Not found')
    const { user, admin } = await mfgContext()
    const b = await request.json().catch(() => null) as { action?: string; stage?: string; note?: string; tracking_number?: string } | null
    if (!b) throw new MfgHttpError(400, 'Невалидна заявка.')

    if (b.action === 'open') { const stage = must(await admin.rpc('custom_order_open', { p_order: id, p_owner: user.id })) as string; return { stage } }
    if (b.action !== 'stage' || !b.stage || !(STAGES as readonly string[]).includes(b.stage)) throw new MfgHttpError(400, 'Невалидно действие.')
    const target = b.stage as Stage
    const { data: co } = await admin.from('custom_orders').select('order_id, stage, shop_id').eq('order_id', id).maybeSingle()
    const { data: ord } = await admin.from('orders').select('id, status, shop_id').eq('id', id).maybeSingle()
    if (!co || !ord) throw new MfgHttpError(404, 'Not found')
    const { data: own } = await admin.from('shops').select('id').eq('id', co.shop_id).eq('owner_id', user.id).maybeSingle()
    if (!own) throw new MfgHttpError(403, 'Нямаш достъп до това действие.')
    if (STAGES.indexOf(target) <= STAGES.indexOf(co.stage as Stage)) throw new MfgHttpError(400, 'Етапът може да върви само напред.')
    if (ord.status === 'cancelled' || ord.status === 'new') throw new MfgHttpError(409, 'Поръчката още не е приета за производство.')

    const wantStatus = target === 'completed' ? 'completed' : target === 'shipped' ? 'shipped' : 'processing'
    const from = PATH.indexOf(ord.status as string); const to = PATH.indexOf(wantStatus)
    for (let i = from + 1; i <= to; i++) {
      const form = new FormData(); form.set('status', PATH[i]); if (PATH[i] === 'shipped' && b.tracking_number) form.set('tracking_number', String(b.tracking_number).slice(0, 80))
      const headers = new Headers(request.headers); headers.delete('content-length'); headers.delete('content-type')
      const res = await setOrderStatus(new Request(new URL(`/api/orders/${id}/status`, request.url), { method: 'POST', headers, body: form }), { params: Promise.resolve({ id }) })
      if (!res.ok) throw new MfgHttpError(409, 'Статусът на поръчката не можа да бъде променен.')
    }
    const eventId = must(await admin.rpc('custom_order_set_stage', { p_order: id, p_owner: user.id, p_stage: target, p_note: b.note ?? null })) as number
    return { stage: target, label: STAGE_LABELS[target], event_id: eventId }
  })
}
