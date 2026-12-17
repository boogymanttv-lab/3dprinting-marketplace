import { createAdminClient } from '@/lib/supabase/admin'
import { recordAudit } from '@/lib/foundation/audit'
import { reply, userGate } from '@/lib/foundation/legal-api'

/** G3: the signed-in person downloads their own data (JSON). Only their own rows; at most 5 downloads a day; every download is audited (counts only). */
export async function GET() {
  const g = await userGate('privacy_requests'); if ('res' in g) return g.res
  const admin = createAdminClient()
  const since = new Date(Date.now() - 86_400_000).toISOString()
  const { count } = await admin.from('audit_log').select('id', { count: 'exact', head: true }).eq('action', 'privacy.export').eq('actor_id', g.user.id).gte('created_at', since)
  if ((count ?? 0) >= 5) return reply({ error: 'Too many requests' }, 429)
  const { data, error } = await admin.rpc('privacy_export', { p_user: g.user.id })
  if (error || !data) return reply({ error: 'Unavailable' }, 503)
  await recordAudit({ actorId: g.user.id, actorRole: 'user', action: 'privacy.export', entityType: 'user', entityId: g.user.id, metadata: { by: 'self' } })
  return new Response(JSON.stringify(data, null, 2), { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Content-Disposition': 'attachment; filename="my-data.json"', 'Cache-Control': 'no-store' } })
}
