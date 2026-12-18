import { NextResponse } from 'next/server'
import { getCurrentUserAndRole } from '@/lib/admin-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { CAMPAIGN_BODY_LIMIT, CAMPAIGN_SUBJECT_LIMIT } from '@/lib/marketing-content'
import { brandedMail } from '@/lib/email-composition'
import { recordAudit } from '@/lib/foundation/audit'
import { serviceMailReady } from '@/lib/service-mail-ready'

const uuid = (v: unknown): v is string => typeof v === 'string' && /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i.test(v)
const fail = (error: string, status = 400) => NextResponse.json({ error }, { status })
const audiences = ['all','sellers','buyers']
const reasons = ['security_incident','required_account_change','service_interruption']

async function authorized() {
  const { user, role } = await getCurrentUserAndRole()
  if (!user) return { response: fail('Необходим е вход.', 401) }
  if (role !== 'super_admin') return { response: fail('Нямаш достъп.', 403) }
  return { user, role }
}

export async function GET(request: Request) {
  const auth = await authorized()
  if (auth.response) return auth.response
  const p = new URL(request.url).searchParams
  const audience = p.get('audience') ?? 'all'
  const offset = Number(p.get('offset') ?? 0)
  if (!audiences.includes(audience) || !Number.isSafeInteger(offset) || offset < 0 || offset > 1000000) return fail('Невалиден филтър.')
  const db = createAdminClient()
  const [list, notices, announcements] = await Promise.all([
    db.rpc('admin_communication_audience', { p_audience: audience, p_offset: offset, p_limit: 50 }),
    db.rpc('admin_service_notice_history'),
    db.from('platform_announcements').select('id,request_key,title,body,published_at,created_at').order('created_at', { ascending: false }).limit(50),
  ])
  if (list.error || notices.error || announcements.error) return fail('Данните не са достъпни.', 503)
  return NextResponse.json({ list: list.data, notices: notices.data, announcements: announcements.data,
    queueEnabled: serviceMailReady() }, { headers: { 'Cache-Control': 'private, no-store' } })
}

export async function POST(request: Request) {
  const auth = await authorized()
  if (auth.response || !auth.user) return auth.response ?? fail('Необходим е вход.', 401)
  const input = await request.json().catch(() => null)
  const title = typeof input?.title === 'string' ? input.title.trim() : ''
  const body = typeof input?.body === 'string' ? input.body.trim() : ''
  if (!uuid(input?.key) || !title || /[\r\n]/.test(title) || title.length > CAMPAIGN_SUBJECT_LIMIT ||
      !body || body.length > CAMPAIGN_BODY_LIMIT) return fail('Попълни валидни заглавие и текст.')
  const db = createAdminClient()
  if (input.action === 'announcement_draft' || input.action === 'announcement_publish') {
    const published = input.action === 'announcement_publish'
    const { error } = await db.from('platform_announcements').upsert({
      request_key: input.key, created_by: auth.user.id, title, body,
      published_at: published ? new Date().toISOString() : null, updated_at: new Date().toISOString(),
    }, { onConflict: 'request_key', ignoreDuplicates: false })
    if (error) return fail('Съобщението не можа да се запази.', 503)
    await recordAudit({ actorId: auth.user.id, actorRole: auth.role, action: published ? 'admin.announcement.publish' : 'admin.announcement.draft',
      entityType: 'announcement', metadata: {} })
    return NextResponse.json({ ok: true })
  }
  if (input.action !== 'service_queue') return fail('Невалидно действие.')
  if (!serviceMailReady()) return fail('Служебната опашка не е конфигурирана.', 409)
  const reason = input.reason, audience = input.audience
  const justification = typeof input.justification === 'string' ? input.justification.trim() : ''
  const users: string[] = Array.isArray(input.users) ? [...new Set<string>(input.users.filter(uuid))] : []
  if (!reasons.includes(reason) || ![...audiences,'selected'].includes(audience) || input.necessary !== true ||
      justification.length < 10 || justification.length > 1000 || users.length > 5000 ||
      (audience === 'selected' && !users.length)) return fail('Потвърди необходимостта, основанието и засегнатите получатели.')
  const html = brandedMail(title, body)
  if (!Number.isSafeInteger(input.expectedCount) || input.expectedCount < 1) return fail('Провери броя получатели.')
  const { data, error } = await db.rpc('admin_queue_service_notice_checked', {
    p_key: input.key, p_actor: auth.user.id, p_reason: reason, p_justification: justification,
    p_audience: audience, p_users: users, p_subject: title, p_body: body, p_html: html, p_expected: input.expectedCount,
  })
  if (error || !data) return fail('Опашката не можа да бъде записана. Провери обхвата (до 5000).', 503)
  await recordAudit({ actorId: auth.user.id, actorRole: auth.role, action: 'admin.service.queue', entityType: 'email',
    metadata: { audience, reason, count: data.count } })
  return NextResponse.json({ ok: true, count: data.count })
}
