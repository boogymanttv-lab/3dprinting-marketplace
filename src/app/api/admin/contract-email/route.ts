import { NextResponse } from 'next/server'
import { getCurrentUserAndRole } from '@/lib/admin-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { noticeWorkflow, noticeAudienceRows, noticeSendingReady } from '@/lib/plans/notice-workflow'
import { contractBody, renderContract, validContractBody } from '@/lib/email-composition'
import { noticeDates } from '@/lib/plans/transition-notice.mjs'
import { recordAudit } from '@/lib/foundation/audit'
import { sendAdminTest } from '@/lib/admin-email-test'

export const dynamic = 'force-dynamic'
const uuid = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v)
const fail = (status = 400) => NextResponse.json({ error: 'Действието е отказано. Провери датите, получателите и състоянието.' }, { status })
type Saved = { shop_id: string; owner_id: string; current_cap: number | null; future_cap: number | null; active_count: number; excess_count: number; subject: string; html: string; body_text: string }

export async function GET() {
  const { user, role } = await getCurrentUserAndRole()
  if (!user || role !== 'super_admin') return fail(403)
  const db = createAdminClient()
  const [workflow, meta] = await Promise.all([noticeWorkflow(db),
    db.from('plan_notice_versions').select('id,message_subject,message_body').order('created_at', { ascending: false }).limit(10)])
  if (!workflow || meta.error) return fail(503)
  const versions = []
  for (const v of workflow.versions) {
    const { data: first, error } = await db.from('plan_notice_recipients').select('subject').eq('version_id', v.id).limit(1).maybeSingle()
    if (error) return fail(503)
    const m = meta.data?.find(x => x.id === v.id)
    versions.push({ id: v.id, start: v.start_on, end: v.end_on, state: v.state, count: v.recipients.length,
      subject: m?.message_subject ?? first?.subject ?? '', body: m?.message_body ?? contractBody(v.intro),
      delivery: { delivered: v.recipients.filter(r => r.delivery_state === 'delivered').length,
        sent: v.recipients.filter(r => r.email_state === 'sent').length, failed: v.recipients.filter(r => ['failed','bounced'].includes(r.delivery_state ?? '') || r.email_state === 'failed').length },
      managed: Boolean(m?.message_subject) })
  }
  return NextResponse.json({ audience: workflow.audience, versions, sendingReady: noticeSendingReady() }, { headers: { 'Cache-Control': 'private, no-store' } })
}

export async function POST(request: Request) {
  const { user, role } = await getCurrentUserAndRole()
  if (!user || role !== 'super_admin') return fail(403)
  const p = await request.json().catch(() => null)
  const db = createAdminClient()
  if (p?.action === 'approve' || p?.action === 'queue') {
    if (!uuid(p.id) || p.confirm !== (p.action === 'approve' ? 'ОДОБРЯВАМ' : 'ИЗПРАТИ')) return fail()
    if (p.action === 'queue' && !noticeSendingReady()) return fail(409)
    const { data: version } = await db.from('plan_notice_versions').select('message_subject').eq('id', p.id).maybeSingle()
    if (!version?.message_subject) return fail(409)
    const { data, error } = await db.rpc(p.action === 'approve' ? 'plan_notice_approve' : 'plan_notice_queue', { p_actor: user.id, p_version: p.id })
    if (error || !data) return fail(409)
    await recordAudit({ actorId: user.id, actorRole: role, action: 'admin.contract_email.' + p.action, entityType: 'email', metadata: {} })
    return NextResponse.json({ ok: true })
  }
  if (!['draft','preview','test'].includes(p?.action)) return fail()
  const subject = typeof p.subject === 'string' ? p.subject.trim() : ''
  const body = typeof p.body === 'string' ? p.body.trim() : ''
  if (!subject || subject.length > 150 || /[\r\n]/.test(subject) || !validContractBody(body) ||
    !noticeDates(p.start ?? '') || !noticeDates(p.end ?? '') || p.end < p.start || !Array.isArray(p.shops) ||
    !p.shops.length || p.shops.length > 5000 || !p.shops.every(uuid)) return fail()
  const span = (Date.parse(p.end) - Date.parse(p.start)) / 86400000
  if (span < 30 || span > 365) return fail()
  const ids = [...new Set<string>(p.shops)]
  if (ids.length !== p.shops.length) return fail()
  try {
    const audience = await noticeAudienceRows(db)
    const rows = audience.filter(r => ids.includes(r.shop_id))
    if (rows.length !== ids.length) return fail(409)
    let source: { start_on: string; end_on: string; intro: string; message_subject: string | null; message_body: string | null } | null = null
    const saved = new Map<string, Saved>()
    if (p.source && uuid(p.source)) {
      const r = await db.from('plan_notice_versions').select('start_on,end_on,intro,message_subject,message_body').eq('id', p.source).maybeSingle()
      if (r.error || !r.data) return fail(409)
      source = r.data
      for (let offset = 0; ; offset += 500) {
        const batch = await db.from('plan_notice_recipients').select('shop_id,owner_id,current_cap,future_cap,active_count,excess_count,subject,html,body_text')
          .eq('version_id', p.source).order('shop_id').range(offset, offset + 499).throwOnError()
        const data = (batch.data ?? []) as Saved[]
        for (const row of data) saved.set(row.shop_id, row)
        if (data.length < 500) break
      }
    }
    const intro = body.split(/\r?\n/)[0].trim().slice(0, 500) || subject
    const rendered = rows.map(row => {
      const old = saved.get(row.shop_id)
      const unchanged = source && old && old.owner_id === row.owner_id && old.current_cap === row.current_cap &&
        old.future_cap === row.future_cap && old.excess_count === row.excess_count && source.start_on === p.start && source.end_on === p.end &&
        subject === (source.message_subject ?? old.subject) && body === (source.message_body ?? contractBody(source.intro))
      const content = unchanged ? { subject: old.subject, html: old.html, body_text: old.body_text } : renderContract(subject, body, row, p.start, p.end)
      return { ...row, ...content }
    })
    const preview = rendered.find(r => r.shop_id === p.previewShop) ?? rendered[0]
    if (p.action === 'preview') return NextResponse.json({ html: preview.html })
    if (p.action === 'test') {
      if (!user.email_confirmed_at) return fail(409)
      await sendAdminTest(user.email, subject, preview.html, p.key)
      return NextResponse.json({ ok: true })
    }
    const { data: id, error } = await db.rpc('admin_create_contract_email', { p_actor: user.id, p_intro: intro,
      p_start: p.start, p_end: p.end, p_rows: rendered, p_subject: subject, p_body: body })
    if (error || !id) return fail(409)
    await recordAudit({ actorId: user.id, actorRole: role, action: 'admin.contract_email.draft', entityType: 'email', metadata: { count: rows.length } })
    return NextResponse.json({ ok: true, id, count: rows.length })
  } catch { return fail(503) }
}
