import { createAdminClient } from '@/lib/supabase/admin'
import { adminGate, body, reply, rpcError, str, uuid } from '@/lib/foundation/legal-api'

/** G8: status, risk, measures and the two notification stamps. Closing needs recorded measures; a closed incident is final; events are append-only. */
export async function PATCH(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const g = await adminGate('super_admin'); if ('res' in g) return g.res
  const id = uuid((await ctx.params).id); const b = await body(request)
  if (!id) return reply({ error: 'invalid' }, 400)
  const status = typeof b?.status === 'string' && ['contained', 'assessing', 'notified', 'closed'].includes(b.status) ? b.status : null
  const risk = typeof b?.risk === 'string' && ['unknown', 'low', 'medium', 'high'].includes(b.risk) ? b.risk : null
  const measures = b?.measures ? str(b.measures, 10, 4000) : null, note = b?.note ? str(b.note, 1, 1000) : null
  if ((b?.measures && !measures) || (b?.note && !note) || (!status && !risk && !measures && !note && !b?.authority_notified && !b?.subjects_notified)) return reply({ error: 'invalid' }, 400)
  const { data, error } = await createAdminClient().rpc('incident_update', { p_id: id, p_status: status, p_risk: risk, p_measures: measures,
    p_authority_notified: b?.authority_notified === true, p_subjects_notified: b?.subjects_notified === true, p_note: note, p_actor: g.user.id, p_role: g.role })
  return error ? rpcError(error.message) : reply({ ok: true, status: data })
}
