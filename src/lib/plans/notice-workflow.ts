import type { SupabaseClient } from '@supabase/supabase-js'
import { noticeDates, renderTransitionNotice } from './transition-notice.mjs'

export type NoticeAudienceRow = {
  shop_id: string; owner_id: string; current_cap: number | null; future_cap: number | null
  active_count: number; excess_count: number
}
export type NoticeStatus = {
  recipient_id: string; version_id: string; shop_id: string; start_on: string; end_on: string
  version_state: 'draft' | 'approved' | 'queued'; email_state: string | null; delivery_state: string | null
  valid: boolean; superseded: boolean; name: string
}
export type NoticeVersion = { id: string; intro: string; start_on: string; end_on: string; state: 'draft' | 'approved' | 'queued'; recipients: NoticeStatus[] }
export type NoticeWorkflow = { audience: (NoticeAudienceRow & { name: string })[]; versions: NoticeVersion[] }

export async function noticeAudienceRows(admin: SupabaseClient): Promise<NoticeAudienceRow[]> {
  const rows: NoticeAudienceRow[] = []
  for (let offset = 0; ; offset += 500) {
    const { data } = await admin.rpc('plan_notice_audience').order('shop_id').range(offset, offset + 499).throwOnError()
    const batch = (data ?? []) as NoticeAudienceRow[]
    rows.push(...batch)
    if (batch.length < 500) return rows
  }
}

export function renderNoticeRows(rows: NoticeAudienceRow[], intro: string, start: string) {
  const dates = noticeDates(start)
  if (!dates || !intro.trim() || intro.length > 500) throw new Error('Invalid draft')
  return rows.map(row => {
    const notice = renderTransitionNotice({ intro: intro.trim(), currentLimit: row.current_cap, futureLimit: row.future_cap,
      affected: row.excess_count, startDate: dates.startLabel, endDate: dates.endLabel })
    return { ...row, subject: notice.subject, html: notice.html, body_text: notice.text }
  })
}

export async function noticeWorkflow(admin: SupabaseClient): Promise<NoticeWorkflow | null> {
  try {
    const [audience, versionsResult] = await Promise.all([
      noticeAudienceRows(admin),
      admin.from('plan_notice_versions').select('id,intro,start_on,end_on,state').order('created_at', { ascending: false }).limit(10).throwOnError(),
    ])
    const versions = (versionsResult.data ?? []) as Omit<NoticeVersion, 'recipients'>[]
    const statuses: Omit<NoticeStatus, 'name'>[] = []
    for (const version of versions) {
      for (let offset = 0; ; offset += 500) {
        const { data } = await admin.rpc('plan_notice_status', { p_version: version.id }).range(offset, offset + 499).throwOnError()
        const batch = (data ?? []) as Omit<NoticeStatus, 'name'>[]
        statuses.push(...batch)
        if (batch.length < 500) break
      }
    }
    const ids = [...new Set([...audience.map(a => a.shop_id), ...statuses.map(s => s.shop_id)])]
    const names = new Map<string, string>()
    for (let i = 0; i < ids.length; i += 500) {
      const { data } = await admin.from('shops').select('id,name').in('id', ids.slice(i, i + 500)).throwOnError()
      for (const shop of data ?? []) names.set(shop.id, shop.name ?? shop.id)
    }
    return {
      audience: audience.map(a => ({ ...a, name: names.get(a.shop_id) ?? a.shop_id })),
      versions: versions.map(v => ({ ...v, recipients: statuses.filter(s => s.version_id === v.id)
        .map(s => ({ ...s, name: names.get(s.shop_id) ?? s.shop_id })) })),
    }
  } catch { return null } // Migration not yet installed or read failed. Never offer an executable send.
}

export function proposedNoticeDate() {
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Sofia' }).format(new Date())
  const d = new Date(today + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + 14)
  d.setUTCDate(d.getUTCDate() + (8 - d.getUTCDay()) % 7)
  return d.toISOString().slice(0, 10)
}

export function noticeSendingReady() {
  return process.env.STRIPE_MODE === 'live' && process.env.PRINTINGBG_EMAIL_BUDGET === 'on' &&
    process.env.PRINTINGBG_BILLING_LIFECYCLE === 'true' && process.env.PRINTINGBG_PLAN_TRANSITION === 'true' &&
    process.env.PRINTINGBG_PLAN_NOTIFICATIONS === 'true' && Boolean(process.env.RESEND_WEBHOOK_SECRET && process.env.RESEND_API_KEY)
}
