import { createAdminClient } from '@/lib/supabase/admin'
import { body, reply, rpcError, staffGate, uuid } from '@/lib/foundation/legal-api'

/**
 * G4: guarded anonymisation. `check` is read-only. `execute` needs a super_admin, a verified erasure request, an empty blocker list and the typed confirmation.
 * Financial records (orders, billing documents, ledger), the consent register and the audit log are kept. The sign-in is then disabled and the e-mail replaced;
 * the auth user is NOT hard-deleted (that would cascade into shops and finance rows).
 */
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const g = await staffGate('privacy_requests', 'super_admin'); if ('res' in g) return g.res
  const id = uuid((await ctx.params).id); const b = await body(request)
  if (!id) return reply({ error: 'invalid' }, 400)
  const admin = createAdminClient()
  const { data: req } = await admin.from('privacy_requests').select('subject_id, kind, status').eq('id', id).maybeSingle()
  if (!req?.subject_id || req.kind !== 'erasure') return reply({ error: 'Not found' }, 404)
  if (b?.action === 'check') {
    const { data, error } = await admin.rpc('privacy_erasure_check', { p_user: req.subject_id })
    return error ? rpcError(error.message) : reply({ ok: true, ...(data as object) })
  }
  if (b?.action !== 'execute' || typeof b.confirm !== 'string') return reply({ error: 'invalid' }, 400)
  const { data, error } = await admin.rpc('privacy_erase', { p_user: req.subject_id, p_request: id, p_confirm: b.confirm, p_actor: g.user.id, p_role: g.role })
  if (error) return /confirmation_required|identity_not_verified|erasure_blocked/.test(error.message) ? reply({ error: error.message.replace(/^.*?([a-z_]+)$/, '$1') }, 409) : rpcError(error.message)
  const anon = (data as { anonymised_email: string }).anonymised_email
  const auth = await admin.auth.admin.updateUserById(req.subject_id, { email: anon, ban_duration: '876000h', user_metadata: {} })
  return reply({ ok: true, sign_in_disabled: !auth.error })
}
