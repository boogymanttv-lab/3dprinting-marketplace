import { NextResponse } from 'next/server'
import { getCurrentUserAndRole } from '@/lib/admin-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { budgetEnabled } from '@/lib/email-budget'
import { noticeAudienceRows, renderNoticeRows } from '@/lib/plans/notice-workflow'
import { noticeDates } from '@/lib/plans/transition-notice.mjs'

const uuid = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v)
const reply = (data: object, status = 200) => NextResponse.json(data, { status, headers: { 'Cache-Control': 'no-store' } })
const sendingReady = () => process.env.STRIPE_MODE === 'live' && budgetEnabled() &&
  process.env.PRINTINGBG_BILLING_LIFECYCLE === 'true' && process.env.PRINTINGBG_PLAN_TRANSITION === 'true' &&
  process.env.PRINTINGBG_PLAN_NOTIFICATIONS === 'true' && Boolean(process.env.RESEND_WEBHOOK_SECRET && process.env.RESEND_API_KEY)

export async function GET(request: Request) {
  const { user, role } = await getCurrentUserAndRole()
  if (!user || role !== 'super_admin') return reply({ error: 'Достъпът е отказан.' }, 403)
  const id = new URL(request.url).searchParams.get('recipient')
  if (!uuid(id)) return reply({ error: 'Невалиден получател.' }, 400)
  const admin = createAdminClient()
  const { data, error } = await admin.from('plan_notice_recipients').select('html').eq('id', id).maybeSingle()
  if (error || !data) return reply({ error: 'Прегледът е недостъпен.' }, 404)
  const { data: attempts, error: attemptError } = await admin.from('plan_notifications').select('id,created_at,email_state')
    .contains('payload', { recipient_id: id }).order('created_at', { ascending: false }).limit(50)
  if (attemptError) return reply({ error: 'Историята е недостъпна.' }, 503)
  const keys = (attempts ?? []).map(a => 'plan-notification/' + a.id)
  const ledger = keys.length ? await admin.from('email_budget_ledger').select('idem_key,delivery_state')
    .in('idem_key', keys).order('created_at', { ascending: false }).throwOnError() : { data: [] }
  const history = (attempts ?? []).map(a => ({ at: a.created_at, state: a.email_state,
    delivery: ledger.data?.find(l => l.idem_key === 'plan-notification/' + a.id)?.delivery_state ?? null }))
  return reply({ html: data.html, history })
}

export async function POST(request: Request) {
  const { user, role } = await getCurrentUserAndRole()
  if (!user || role !== 'super_admin') return reply({ error: 'Достъпът е отказан.' }, 403)
  const origin = request.headers.get('origin')
  if ((origin && origin !== new URL(request.url).origin) || !request.headers.get('content-type')?.includes('application/json'))
    return reply({ error: 'Невалидна заявка.' }, 403)
  const input = await request.json().catch(() => null)
  const admin = createAdminClient()
  try {
    // Refuse the new workflow until the 31-day database contract is installed.
    await admin.rpc('plan_notice_status_v2', { p_version: null }).limit(1).throwOnError()
    if (input?.action === 'draft') {
      if (typeof input.intro !== 'string' || !input.intro.trim() || input.intro.length > 500 ||
          typeof input.start !== 'string' || !noticeDates(input.start)) return reply({ error: 'Невалиден текст или дата.' }, 400)
      const rows = renderNoticeRows(await noticeAudienceRows(admin), input.intro, input.start)
      const { data } = await admin.rpc('plan_notice_create', { p_actor: user.id, p_intro: input.intro.trim(), p_start: input.start, p_rows: rows }).throwOnError()
      return reply({ id: data })
    }
    if (input?.action === 'approve' && uuid(input.id) && input.confirm === 'ОДОБРЯВАМ') {
      const { data } = await admin.rpc('plan_notice_approve', { p_actor: user.id, p_version: input.id }).throwOnError()
      return data ? reply({ ok: true }) : reply({ error: 'Версията не може да бъде одобрена.' }, 409)
    }
    if (input?.action === 'queue' && uuid(input.id) && input.confirm === 'ИЗПРАТИ') {
      if (!sendingReady()) return reply({ error: 'Изпращането е блокирано до активиране на защитения worker и бюджета.' }, 409)
      const { data } = await admin.rpc('plan_notice_queue', { p_actor: user.id, p_version: input.id }).throwOnError()
      return reply({ queued: data })
    }
    if (input?.action === 'retry' && uuid(input.id) && input.confirm === 'ПОВТОРИ') {
      if (!sendingReady()) return reply({ error: 'Изпращането е блокирано.' }, 409)
      await admin.rpc('plan_notice_retry', { p_actor: user.id, p_recipient: input.id }).throwOnError()
      return reply({ ok: true })
    }
    return reply({ error: 'Невалидно действие.' }, 400)
  } catch { return reply({ error: 'Действието е отказано. Провери датата, актуалността на списъка и състоянието.' }, 409) }
}
