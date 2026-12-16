import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { ruleConfig, ruleEnabled } from '@/lib/foundation/rules'
import { mailText, queueLegalMail } from '@/lib/foundation/legal-mail'
import { body, reply, rpcError, str, uuid } from '@/lib/foundation/legal-api'

const CATEGORIES = ['unsafe_product', 'counterfeit', 'illegal', 'other']
/** R6: public safety report. Logged-in users need no e-mail; guests must give one (to receive the decision). Rate-limited in the database. */
export async function POST(request: Request) {
  if (!(await ruleEnabled('safety_reports'))) return reply({ error: 'Not found' }, 404)
  const b = await body(request); const listing = uuid(b?.listing_id); const description = str(b?.description, 10, 2000)
  const category = typeof b?.category === 'string' && CATEGORIES.includes(b.category) ? b.category : null
  const supabase = await createClient(); const { data: { user } } = await supabase.auth.getUser()
  const email = user?.email ?? (typeof b?.email === 'string' && /^[^@\s]{1,64}@[^@\s]{1,190}\.[^@\s]{2,}$/.test(b.email.trim()) ? b.email.trim().toLowerCase() : null)
  if (!listing || !description || !category || !email) return reply({ error: 'invalid' }, 400)
  const admin = createAdminClient()
  const max = Number((await ruleConfig('safety_reports')).max_per_hour ?? 5)
  const { data, error } = await admin.rpc('safety_report_submit', { p_listing: listing, p_reporter: user?.id ?? null, p_email: email, p_category: category, p_description: description, p_max_per_hour: Number.isFinite(max) ? max : 5 })
  if (error) return rpcError(error.message)
  await queueLegalMail(admin, { dedupe: `safety-ack:${data}`, kind: 'safety_reporter', to: email, ...mailText.safetyReporter() })
  return reply({ ok: true })
}
