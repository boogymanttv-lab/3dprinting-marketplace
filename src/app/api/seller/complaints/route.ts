import { createAdminClient } from '@/lib/supabase/admin'
import { body, ownShop, reply, rpcError, str, userGate, uuid } from '@/lib/foundation/legal-api'

/** R8: a seller files a complaint for their OWN shop (the shop comes from the session). Rate-limited in the database; the due date is configurable. */
export async function POST(request: Request) {
  const g = await userGate('seller_complaints'); if ('res' in g) return g.res
  const shop = await ownShop(g.supabase, g.user.id); if (!shop) return reply({ error: 'Not found' }, 404)
  const b = await body(request); const subject = str(b?.subject, 5, 120), text = str(b?.body, 10, 3000)
  const category = typeof b?.category === 'string' && ['restriction', 'payment', 'platform', 'other'].includes(b.category) ? b.category : null
  const restriction = b?.restriction_id ? uuid(b.restriction_id) : null
  if (!subject || !text || !category || (b?.restriction_id && !restriction)) return reply({ error: 'invalid' }, 400)
  const { error } = await createAdminClient().rpc('seller_complaint_submit', { p_shop: shop.id, p_restriction: restriction, p_category: category, p_subject: subject, p_body: text })
  return error ? rpcError(error.message) : reply({ ok: true })
}
