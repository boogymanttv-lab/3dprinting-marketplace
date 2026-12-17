import { MfgHttpError, UUID, mfgContext, mfgResponse, must } from '@/lib/manufacturing/server'
import { parseOffer } from '@/lib/manufacturing/spec'

export const dynamic = 'force-dynamic'
/** Submit or edit the caller's structured offer. The total is computed in the database function (unit × quantity + services + shipping); editing keeps every previous revision. */
export async function POST(request: Request) {
  return mfgResponse(async () => {
    const { user, admin } = await mfgContext()
    const b = await request.json().catch(() => null) as Record<string, unknown> | null
    if (!b || typeof b.request_id !== 'string' || !UUID.test(b.request_id)) throw new MfgHttpError(400, 'Невалидна заявка.')
    const parsed = parseOffer(b)
    if (!parsed.ok) throw new MfgHttpError(400, 'Невалидно поле: ' + parsed.error)
    const o = parsed.value
    const rows = must(await admin.rpc('request_offer_submit', {
      p_owner: user.id, p_request: b.request_id, p_unit: o.unit_price, p_qty: o.quantity, p_services: o.services, p_shipping: o.shipping_price, p_eta: o.eta_days, p_message: o.message, p_valid_days: o.valid_days,
    })) as { offer_id: string; revision: number; total: number }[]
    return { offer_id: rows[0].offer_id, revision: rows[0].revision, total: Number(rows[0].total) }
  })
}
