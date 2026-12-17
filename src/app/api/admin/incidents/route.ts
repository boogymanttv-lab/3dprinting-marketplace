import { createAdminClient } from '@/lib/supabase/admin'
import { adminGate, body, reply, rpcError, str } from '@/lib/foundation/legal-api'

const RISKS = ['unknown', 'low', 'medium', 'high']
/** G8: opens an incident record (super_admin). The notice deadline is configuration (placeholder, unconfirmed) and only shows a date; nothing is sent. */
export async function POST(request: Request) {
  const g = await adminGate('super_admin'); if ('res' in g) return g.res
  const b = await body(request)
  const title = str(b?.title, 5, 200), description = str(b?.description, 10, 4000)
  const risk = typeof b?.risk === 'string' && RISKS.includes(b.risk) ? b.risk : 'unknown'
  const categories = typeof b?.categories === 'string' ? b.categories.split(',').map(x => x.trim().toLowerCase()).filter(x => /^[a-z_]{2,40}$/.test(x)).slice(0, 10) : []
  const subjects = b?.subjects == null || b.subjects === '' ? null : Number(b.subjects)
  const occurred = b?.occurred_at ? new Date(String(b.occurred_at)) : null
  if (!title || !description || (subjects !== null && (!Number.isInteger(subjects) || subjects < 0)) || (occurred && Number.isNaN(occurred.getTime()))) return reply({ error: 'invalid' }, 400)
  const admin = createAdminClient()
  const { data: rule } = await admin.from('legal_rules').select('config').eq('key', 'data_retention').maybeSingle()
  const hours = Number((rule?.config as Record<string, unknown> | null)?.authority_notice_hours) || 72
  const { data, error } = await admin.rpc('incident_open', { p_title: title, p_description: description, p_categories: categories, p_subjects: subjects, p_risk: risk,
    p_occurred: occurred?.toISOString() ?? null, p_hours: hours, p_actor: g.user.id, p_role: g.role })
  return error ? rpcError(error.message) : reply({ ok: true, id: data })
}
