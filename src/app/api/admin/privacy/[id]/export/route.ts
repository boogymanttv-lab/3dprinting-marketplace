import { createAdminClient } from '@/lib/supabase/admin'
import { recordAudit } from '@/lib/foundation/audit'
import { reply, staffGate, uuid } from '@/lib/foundation/legal-api'

/** G3/G7: staff export for an access or portability request after the identity check. super_admin only, audited. */
export async function GET(_r: Request, ctx: { params: Promise<{ id: string }> }) {
  const g = await staffGate('privacy_requests', 'super_admin'); if ('res' in g) return g.res
  const id = uuid((await ctx.params).id); if (!id) return reply({ error: 'invalid' }, 400)
  const admin = createAdminClient()
  const { data: req } = await admin.from('privacy_requests').select('subject_id, kind, identity_verified_at').eq('id', id).maybeSingle()
  if (!req?.subject_id || !['access', 'portability'].includes(req.kind)) return reply({ error: 'Not found' }, 404)
  if (!req.identity_verified_at) return reply({ error: 'identity_not_verified' }, 409)
  const { data, error } = await admin.rpc('privacy_export', { p_user: req.subject_id })
  if (error || !data) return reply({ error: 'Unavailable' }, 503)
  await recordAudit({ actorId: g.user.id, actorRole: g.role, action: 'privacy.export', entityType: 'privacy_request', entityId: id, metadata: { by: 'staff' } })
  return new Response(JSON.stringify(data, null, 2), { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Content-Disposition': 'attachment; filename="data-export.json"', 'Cache-Control': 'no-store' } })
}
