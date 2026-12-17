import { createAdminClient } from '@/lib/supabase/admin'
import { body, reply, rpcError, staffGate, str, uuid } from '@/lib/foundation/legal-api'

/** G7: staff handle a request. Closing and extending need a written reason; identity is verified explicitly; a closed request is final. */
export async function PATCH(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const g = await staffGate('privacy_requests', 'operator'); if ('res' in g) return g.res
  const id = uuid((await ctx.params).id); const b = await body(request)
  if (!id) return reply({ error: 'invalid' }, 400)
  const status = typeof b?.status === 'string' && ['in_progress', 'completed', 'rejected'].includes(b.status) ? b.status : null
  const decision = b?.decision == null || b.decision === '' ? null : str(b.decision, 10, 1000)
  const extend = b?.extend_days == null || b.extend_days === '' ? 0 : Number(b.extend_days)
  if ((b?.decision && !decision) || !Number.isInteger(extend) || extend < 0 || extend > 90 || (!status && !b?.verify && extend === 0)) return reply({ error: 'invalid' }, 400)
  const { data, error } = await createAdminClient().rpc('privacy_request_update', { p_id: id, p_status: status, p_decision: decision, p_verify: b?.verify === true, p_extend_days: extend, p_actor: g.user.id, p_role: g.role })
  if (error) return rpcError(error.message)
  return reply({ ok: true, status: data })
}
