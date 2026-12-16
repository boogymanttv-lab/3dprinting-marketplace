import { createAdminClient } from '@/lib/supabase/admin'
import { mailText, ownerEmail, queueLegalMail } from '@/lib/foundation/legal-mail'
import { body, reply, rpcError, staffGate, str, uuid } from '@/lib/foundation/legal-api'

const KINDS = ['listing_limit', 'visibility_reduced', 'suspension', 'other']
/** R7: a reasoned restriction on a seller. Records it with the notice; it does NOT enforce anything by itself (no automatic hiding or suspension). */
export async function POST(request: Request) {
  const g = await staffGate('terms_notice', 'operator'); if ('res' in g) return g.res
  const b = await body(request); const shop = uuid(b?.shop_id); const days = Number(b?.days)
  const kind = typeof b?.kind === 'string' && KINDS.includes(b.kind) ? b.kind : null
  const code = typeof b?.reason_code === 'string' && /^[a-z_]{3,40}$/.test(b.reason_code) ? b.reason_code : null
  const text = str(b?.reason_text, 20, 2000); const exception = b?.exception == null || b.exception === '' ? null : str(b.exception, 10, 500)
  if (!shop || !kind || !code || !text || !Number.isInteger(days) || days < 0 || days > 365 || (b?.exception && !exception)) return reply({ error: 'invalid' }, 400)
  const admin = createAdminClient()
  const { data: id, error } = await admin.rpc('restriction_create', { p_shop: shop, p_kind: kind, p_code: code, p_text: text, p_days: days, p_exception: exception, p_actor: g.user.id, p_role: g.role })
  if (error) return /foreign key|violates/.test(error.message) ? reply({ error: 'Not found' }, 404) : rpcError(error.message)
  const { data: r } = await admin.from('seller_restrictions').select('effective_at').eq('id', id).single()
  await queueLegalMail(admin, { dedupe: `restriction:${id}`, kind: 'restriction_notice', to: await ownerEmail(admin, shop), ...mailText.restriction(text, String(r!.effective_at).slice(0, 10)) })
  return reply({ ok: true })
}
