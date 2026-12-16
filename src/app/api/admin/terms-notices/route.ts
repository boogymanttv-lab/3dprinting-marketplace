import { createAdminClient } from '@/lib/supabase/admin'
import { mailText, queueLegalMail } from '@/lib/foundation/legal-mail'
import { body, reply, rpcError, staffGate, str, uuid } from '@/lib/foundation/legal-api'

/** R7: notice of a published terms version. The database refuses a notice period shorter than the configured minimum unless a written exception is given. */
export async function POST(request: Request) {
  const g = await staffGate('terms_notice', 'super_admin'); if ('res' in g) return g.res
  const b = await body(request); const doc = uuid(b?.document_id); const days = Number(b?.days)
  const exception = b?.exception == null || b.exception === '' ? null : str(b.exception, 10, 500)
  if (!doc || !Number.isInteger(days) || days < 0 || days > 365 || (b?.exception && !exception)) return reply({ error: 'invalid' }, 400)
  const admin = createAdminClient()
  const { data: id, error } = await admin.rpc('terms_notice_create', { p_document: doc, p_days: days, p_exception: exception, p_actor: g.user.id, p_role: g.role })
  if (error) return rpcError(error.message)
  const [{ data: d }, { data: n }, { data: shops }] = await Promise.all([admin.from('legal_documents').select('title,slug').eq('id', doc).single(),
    admin.from('terms_notices').select('effective_at').eq('id', id).single(), admin.from('shops').select('id,owner_id').limit(1000)])
  let queued = 0
  for (const s of shops ?? []) {
    const email = (await admin.auth.admin.getUserById(s.owner_id)).data.user?.email
    const m = mailText.terms(d!.title, String(n!.effective_at).slice(0, 10), `${process.env.NEXT_PUBLIC_APP_URL ?? 'https://www.3dprintingbg.com'}/legal/${d!.slug}`)
    if (await queueLegalMail(admin, { dedupe: `terms:${id}:${s.id}`, kind: 'terms_notice', to: email, ...m })) queued++
  }
  return reply({ ok: true, queued })
}
