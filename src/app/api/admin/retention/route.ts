import { createAdminClient } from '@/lib/supabase/admin'
import { adminGate, body, reply, rpcError } from '@/lib/foundation/legal-api'
import { recordAudit } from '@/lib/foundation/audit'

/** G5: PATCH sets one policy (period at least 30 days, enabled flag); POST runs a dry run, or applies when `apply` is true. All off until set; super_admin only. */
export async function PATCH(request: Request) {
  const g = await adminGate('super_admin'); if ('res' in g) return g.res
  const b = await body(request); const days = b?.days == null || b.days === '' ? null : Number(b.days)
  if (typeof b?.key !== 'string' || (days !== null && (!Number.isInteger(days) || days < 30 || days > 3650)) || (b.enabled === true && days === null)) return reply({ error: 'invalid' }, 400)
  const { error, data } = await createAdminClient().from('retention_policies').update({ days, enabled: b.enabled === true }).eq('key', b.key).select('key')
  if (error || !data?.length) return reply({ error: 'Not found' }, 404)
  await recordAudit({ actorId: g.user.id, actorRole: g.role, action: 'retention.policy', entityType: 'retention', entityId: b.key, metadata: { days, enabled: b.enabled === true } })
  return reply({ ok: true })
}
export async function POST(request: Request) {
  const g = await adminGate('super_admin'); if ('res' in g) return g.res
  const b = await body(request)
  const { data, error } = await createAdminClient().rpc('retention_run', { p_apply: b?.apply === true, p_actor: g.user.id, p_role: g.role })
  return error ? rpcError(error.message) : reply({ ok: true, ...(data as object) })
}
