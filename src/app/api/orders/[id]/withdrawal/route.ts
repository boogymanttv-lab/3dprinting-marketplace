import { createAdminClient } from '@/lib/supabase/admin'
import { ruleConfig, ruleEnabled } from '@/lib/foundation/rules'
import { mailText, ownerEmail, queueLegalMail } from '@/lib/foundation/legal-mail'
import { body, reply, rpcError, str, userGate, uuid } from '@/lib/foundation/legal-api'

/** R3: the buyer's withdrawal request for their own order. Records the request, confirms receipt by e-mail (durable medium) and informs the seller.
 *  It never refunds, cancels or changes the order. Window and personalised exclusion come from the (unconfirmed, configurable) rules. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const g = await userGate('withdrawal_button'); if ('res' in g) return g.res
  const id = uuid((await params).id); const b = await body(request)
  if (!id) return reply({ error: 'Not found' }, 404)
  const note = b?.note == null ? '' : str(b.note, 0, 1000); if (note === null) return reply({ error: 'invalid' }, 400)
  const admin = createAdminClient()
  const days = Number((await ruleConfig('withdrawal_button')).window_days ?? 14)
  const { data, error } = await admin.rpc('order_withdrawal_request', { p_order: id, p_buyer: g.user.id, p_note: note, p_window_days: Number.isFinite(days) ? days : 14, p_personalised_rule: await ruleEnabled('personalised_items') })
  if (error) return rpcError(error.message)
  const w = data as { id: string; shop_id: string; status: string; rejected_reason: string | null }
  const ref = id.slice(0, 8)
  const buyer = w.status === 'requested' ? mailText.withdrawalBuyer(ref)
    : mailText.withdrawalBuyerRejected(ref, w.rejected_reason === 'personalised' ? 'изделието е изработено по поръчка' : 'срокът за отказ е изтекъл')
  await queueLegalMail(admin, { dedupe: `withdrawal-buyer:${w.id}`, kind: 'withdrawal_buyer', to: g.user.email, ...buyer })
  if (w.status === 'requested') await queueLegalMail(admin, { dedupe: `withdrawal-seller:${w.id}`, kind: 'withdrawal_seller', to: await ownerEmail(admin, w.shop_id), ...mailText.withdrawalSeller(ref) })
  return reply({ ok: true, status: w.status, rejected_reason: w.rejected_reason })
}
