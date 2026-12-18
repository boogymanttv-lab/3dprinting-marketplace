import { NextResponse } from 'next/server'
import { getCurrentUserAndRole } from '@/lib/admin-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { sendBroadcast } from '@/lib/email'
import { unsubscribeUrl } from '@/lib/foundation/privacy'
import { recordAudit } from '@/lib/foundation/audit'
import { CAMPAIGN_BODY_LIMIT, CAMPAIGN_SUBJECT_LIMIT } from '@/lib/marketing-content'

const uuid = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
const fail = (error: string, status = 400) => NextResponse.json({ error }, { status })
export const maxDuration = 30

export async function POST(request: Request) {
  const { user, role } = await getCurrentUserAndRole()
  if (!user) return fail('Необходим е вход.', 401)
  if (role !== 'super_admin') return fail('Нямаш достъп.', 403)
  const input = await request.json().catch(() => null)
  const subject = typeof input?.subject === 'string' ? input.subject.trim() : ''
  const message = typeof input?.message === 'string' ? input.message.trim() : ''
  const action = input?.action
  const audience = input?.audience
  if (!subject || !message || subject.length > CAMPAIGN_SUBJECT_LIMIT || message.length > CAMPAIGN_BODY_LIMIT) return fail('Попълни валидни тема и съобщение.')
  if (!['draft', 'queue', 'test'].includes(action)) return fail('Невалидно действие.')
  const origin = process.env.NEXT_PUBLIC_APP_URL ?? 'https://www.3dprintingbg.com'
  if (action === 'test') {
    if (!user.email) return fail('Няма имейл.')
    const url = unsubscribeUrl(origin, user.id)
    if (!url) return fail('Липсва настройка за отписване.', 409)
    try {
      const result = await sendBroadcast([user.email], subject, message, new Map([[user.email, url]]))
      return result.failed ? fail('Тестовото съобщение не е изпратено.', 503) : NextResponse.json({ ok: true })
    } catch { return fail('Тестовото съобщение не е изпратено.', 503) }
  }
  if (!uuid(input?.key) || (input.id != null && !uuid(input.id)) ||
    !['all', 'sellers', 'buyers', 'selected'].includes(audience)) return fail('Невалидна кампания.')
  if (action === 'queue' && (process.env.PRINTINGBG_MARKETING_MAIL !== 'on' || process.env.PRINTINGBG_EMAIL_BUDGET !== 'on')) {
    return fail('Маркетинговата опашка не е активирана.', 409)
  }
  const selected: string[] = Array.isArray(input.selected) ? [...new Set<string>(input.selected.filter(uuid))] : []
  if (selected.length > 10000) return fail('Твърде много получатели.')
  const db = createAdminClient()
  const { data: pool, error } = await db.rpc('marketing_campaign_audience', { p_audience: audience, p_selected: selected })
  if (error || !Array.isArray(pool)) return fail('Аудиторията не може да бъде проверена.', 503)
  const ids = (pool as { id: string }[]).map(row => row.id)
  if (action === 'queue') {
    if (!unsubscribeUrl(origin, user.id)) return fail('Липсва настройка за отписване.', 409)
    if (!ids.length || input.expectedCount !== ids.length) return fail('Броят на получателите се промени или е нула. Обнови страницата.', 409)
  }
  const { data: id, error: saveError } = await db.rpc('marketing_campaign_save', {
    p_key: input.key, p_id: input.id ?? null, p_actor: user.id, p_subject: subject, p_body: message,
    p_audience: audience, p_send: action === 'queue', p_users: audience === 'selected' || action === 'queue' ? ids : [],
  })
  if (saveError || !id) return fail('Кампанията не можа да бъде запазена.', 503)
  await recordAudit({ actorId: user.id, actorRole: role, action: action === 'queue' ? 'admin.broadcast.queue' : 'admin.broadcast.draft',
    entityType: 'email', metadata: { audience, recipients: action === 'queue' ? ids.length : 0 } })
  return NextResponse.json({ ok: true, id, count: ids.length })
}
