import { createAdminClient } from '@/lib/supabase/admin'
import { mailText, ownerEmail, queueLegalMail } from '@/lib/foundation/legal-mail'
import { body, reply, rpcError, staffGate, str, uuid } from '@/lib/foundation/legal-api'

/** R8: operator answers a seller complaint; the seller is notified by e-mail. */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const g = await staffGate('seller_complaints'); if ('res' in g) return g.res
  const id = uuid((await params).id); const response = str((await body(request))?.response, 10, 3000)
  if (!id || !response) return reply({ error: 'invalid' }, 400)
  const admin = createAdminClient()
  const { data: shop, error } = await admin.rpc('seller_complaint_respond', { p_id: id, p_response: response, p_actor: g.user.id, p_role: g.role })
  if (error) return rpcError(error.message)
  await queueLegalMail(admin, { dedupe: `complaint:${id}`, kind: 'complaint_response', to: await ownerEmail(admin, shop as string), ...mailText.complaint(response) })
  return reply({ ok: true })
}
