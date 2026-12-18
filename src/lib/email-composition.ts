import { escapeCampaignText, renderCampaignBody } from './marketing-content'
import { DEFAULT_NOTICE_INTRO, renderTransitionNotice, noticeDates } from './plans/transition-notice.mjs'

export function eligibleEmail(value: string | null | undefined) {
  if (!value || value.length > 254 || !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i.test(value)) return false
  return !/(^|\.)(invalid|test|example|localhost)$|(^|\.)example\.(com|org|net)$/i.test(value.split('@')[1])
}

export function brandedMail(subject: string, body: string) {
  return `<!doctype html><html lang="bg"><head><meta charset="utf-8"></head><body style="margin:0;background:#f4f3ef;font-family:Arial,Helvetica,sans-serif;color:#191919">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:20px 8px"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background:#fff;border:1px solid #e1dfd9;border-radius:10px"><tr><td style="padding:28px 32px">
  <div style="border-bottom:2px solid #7a5a1e;padding-bottom:16px"><strong style="font-size:20px">3DPrintingBG</strong></div>
  <h1 style="font-size:24px;line-height:1.25;margin:22px 0 12px">${escapeCampaignText(subject)}</h1>
  <div style="line-height:1.6">${renderCampaignBody(body, process.env.NEXT_PUBLIC_SUPABASE_URL)}</div>
  </td></tr></table></td></tr></table></body></html>`
}

// The existing approved notice supplies the initial wording and plan information.
export function contractBody(intro = DEFAULT_NOTICE_INTRO) {
  return renderTransitionNotice({ intro, currentLimit: 1234567, futureLimit: 2345678, affected: 3456789,
    startDate: '{{start}}', endDate: '{{end}}' }).text
    .replace('1234567','{{current_limit}}').replace('2345678','{{future_limit}}').replace('3456789','{{affected}}')
}

export function renderContract(subject: string, body: string, row: { current_cap: number | null; future_cap: number | null; excess_count: number }, start: string, end: string) {
  const dates = noticeDates(start)
  const endDate = noticeDates(end)
  if (!dates || !endDate) throw new Error('Invalid dates')
  const cap = (n: number | null) => n == null ? 'Неограничени' : String(n)
  const values: Record<string,string> = { start: dates.startLabel, end: endDate.startLabel,
    current_limit: cap(row.current_cap), future_limit: cap(row.future_cap), affected: String(row.excess_count) }
  const expanded = body.replace(/\{\{(start|end|current_limit|future_limit|affected)\}\}/g, (_, key: string) => values[key])
  return { subject, html: brandedMail(subject, expanded), body_text: expanded }
}

export function validContractBody(body: string) {
  return body.length > 0 && body.length <= 12000 && body.includes('{{start}}') && body.includes('{{end}}')
}
