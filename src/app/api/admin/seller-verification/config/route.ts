import { adminGate, body, reply, uuid } from '@/lib/foundation/legal-api'
import { createAdminClient } from '@/lib/supabase/admin'

// Publishing and enabling rules require separate explicit super-admin actions.
export async function POST(request: Request) {
  const gate = await adminGate('super_admin')
  if ('res' in gate) return gate.res
  const b = await body(request)
  if (!b || !['draft', 'publish', 'settings', 'onboarding'].includes(String(b.action))) return reply({ error: 'invalid' }, 400)
  const action = String(b.action)
  if (action === 'onboarding') {
    if (b.confirm !== 'ONBOARDING' || typeof b.required !== 'boolean') return reply({ error: 'confirmation_required' }, 400)
    const { error } = await createAdminClient().rpc('seller_onboarding_set_required', { p_actor: gate.user.id, p_required: b.required })
    return error ? reply({ error: 'configuration_unavailable_or_invalid' }, 409) : reply({ ok: true })
  }
  if (action === 'draft' && (typeof b.body !== 'string' || b.body.trim().length < 20 || b.body.length > 20000))
    return reply({ error: 'invalid_body' }, 400)
  if (action === 'publish' && (b.confirm !== 'PUBLISH' || !uuid(b.id))) return reply({ error: 'confirmation_required' }, 400)
  if (action === 'settings' && (b.confirm !== 'SETTINGS' || typeof b.form !== 'boolean' || typeof b.confirmation !== 'boolean'))
    return reply({ error: 'confirmation_required' }, 400)
  const { data, error } = await createAdminClient().rpc('seller_verification_admin_config', {
    p_actor: gate.user.id, p_action: action, p_body: action === 'draft' ? b.body : null,
    p_id: action === 'publish' ? b.id : null, p_form: action === 'settings' && b.form === true,
    p_confirmation: action === 'settings' && b.confirmation === true,
  })
  if (error) return reply({ error: 'configuration_unavailable_or_invalid' }, 409)
  return reply({ ok: true, result: data })
}
