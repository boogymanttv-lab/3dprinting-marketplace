import { createAdminClient } from '@/lib/supabase/admin'
import { mailText, ownerEmail, queueLegalMail } from '@/lib/foundation/legal-mail'
import { body, reply, rpcError, staffGate, str, uuid } from '@/lib/foundation/legal-api'

/** R6: operator decision on a safety report (reasoned; hiding the listing is an explicit, audited choice). Reporter and seller are notified. */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const g = await staffGate('safety_reports'); if ('res' in g) return g.res
  const id = uuid((await params).id); const b = await body(request)
  const status = typeof b?.status === 'string' && ['in_review', 'actioned', 'dismissed'].includes(b.status) ? b.status : null
  const decision = b?.decision == null ? '' : str(b.decision, 0, 1000)
  if (!id || !status || decision === null) return reply({ error: 'invalid' }, 400)
  const admin = createAdminClient()
  const { data: report } = await admin.from('safety_reports').select('listing_id,shop_id,reporter_id,reporter_email').eq('id', id).maybeSingle()
  if (!report) return reply({ error: 'Not found' }, 404)
  const hide = b?.hide_listing === true
  const { error } = await admin.rpc('safety_report_decide', { p_id: id, p_status: status, p_decision: decision, p_hide: hide, p_actor: g.user.id, p_role: g.role })
  if (error) return rpcError(error.message)
  if (status !== 'in_review') {
    await queueLegalMail(admin, { dedupe: `safety-decision:${id}`, kind: 'safety_reporter', to: report.reporter_email, ...mailText.safetyDecision(status, decision) })
    if (status === 'actioned') {
      const { data: l } = await admin.from('listings').select('title').eq('id', report.listing_id).maybeSingle()
      await queueLegalMail(admin, { dedupe: `safety-seller:${id}`, kind: 'safety_seller', to: await ownerEmail(admin, report.shop_id), ...mailText.safetySeller(l?.title ?? '', decision) })
    }
  }
  return reply({ ok: true })
}
