import { createAdminClient } from '@/lib/supabase/admin'
import { ruleConfig } from '@/lib/foundation/rules'
import { PRIVACY_KINDS } from '@/lib/foundation/privacy'
import { body, reply, rpcError, str, userGate } from '@/lib/foundation/legal-api'

/** G7: the person files a request about their own data. Idempotent per kind while open; the response period comes from configuration (unconfirmed). */
export async function POST(request: Request) {
  const g = await userGate('privacy_requests'); if ('res' in g) return g.res
  const b = await body(request)
  const kind = typeof b?.kind === 'string' && (PRIVACY_KINDS as readonly string[]).includes(b.kind) ? b.kind : null
  const note = b?.note == null || b.note === '' ? null : str(b.note, 1, 1000)
  if (!kind || (b?.note && !note)) return reply({ error: 'invalid' }, 400)
  const days = Number((await ruleConfig('privacy_requests')).response_days) || 30
  const { data, error } = await createAdminClient().rpc('privacy_request_submit', { p_user: g.user.id, p_kind: kind, p_note: note, p_days: days })
  if (error) return rpcError(error.message)
  return reply({ ok: true, id: data })
}
