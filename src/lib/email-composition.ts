import { EMAIL_HTML_PREFIX, escapeCampaignText } from './marketing-content'
import { emailFrame, emailFragment, emailPlainText, normalizeEmailBody } from './email-html'
import { DEFAULT_NOTICE_INTRO, renderTransitionNotice, noticeDates } from './plans/transition-notice.mjs'

export function eligibleEmail(value: string | null | undefined) {
  if (!value || value.length > 254 || !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i.test(value)) return false
  return !/(^|\.)(invalid|test|example|localhost)$|(^|\.)example\.(com|org|net)$/i.test(value.split('@')[1])
}

export function brandedMail(subject: string, body: string) {
  return emailFrame(subject, emailFragment(body, true))
}
export function marketingMail(subject: string, body: string, unsubscribe: string) {
  const footer = '<p style="margin:12px 0 0;font-size:13px"><a style="color:#6e501d" href="' +
    escapeCampaignText(unsubscribe) + '">Отпиши се от маркетингови съобщения</a></p>'
  return brandedMail(subject,body).replace('<!--email-footer-->', footer)
}

// Preserve the existing approved wording and plan values when upgrading its presentation.
export function contractBody(intro = DEFAULT_NOTICE_INTRO) {
  return renderTransitionNotice({ intro, currentLimit: 1234567, futureLimit: 2345678, affected: 3456789,
    startDate: '{{start}}', endDate: '{{end}}' }).text
    .replace('1234567','{{current_limit}}').replace('2345678','{{future_limit}}').replace('3456789','{{affected}}')
}
export function contractRichBody(intro = DEFAULT_NOTICE_INTRO) {
  const parts = contractBody(intro).split('\n\n')
  const rows = parts.slice(2,6).map(line => line.split(' · ').map(x => '<td>' + escapeCampaignText(x) + '</td>').join(''))
  const e = escapeCampaignText
  return EMAIL_HTML_PREFIX + '<p>' + e(parts[0]) + '</p><blockquote><strong>' + e(parts[6]) + '</strong></blockquote>' +
    '<table><thead><tr><th>План</th><th>На месец</th><th>Активни обяви</th></tr></thead><tbody>' +
    rows.map(row => '<tr>' + row + '</tr>').join('') + '</tbody></table><p>' + e(parts[1]) + '</p><p>' + e(parts[7]) + '</p>' +
    '<p><a data-email-cta="true" href="https://www.3dprintingbg.com/dashboard/subscription">Управление на абонамента</a></p>' +
    '<p><a href="https://www.3dprintingbg.com/dashboard/listings/limit">Избор на активни обяви</a></p>' +
    '<p>Въпроси? <a href="https://www.3dprintingbg.com/help">Свържи се с платформата</a></p>'
}

export function renderContract(subject: string, body: string, row: { current_cap: number | null; future_cap: number | null; excess_count: number }, start: string, end: string) {
  const dates = noticeDates(start), endDate = noticeDates(end)
  if (!dates || !endDate) throw new Error('Invalid dates')
  const cap = (n: number | null) => n == null ? 'Неограничени' : String(n)
  const values: Record<string,string> = { start: dates.startLabel, end: endDate.startLabel,
    current_limit: cap(row.current_cap), future_limit: cap(row.future_cap), affected: String(row.excess_count) }
  const expanded = normalizeEmailBody(body.replace(/\{\{(start|end|current_limit|future_limit|affected)\}\}/g, (_, key: string) => values[key]))
  return { subject, html: brandedMail(subject, expanded), body_text: emailPlainText(expanded) }
}
export function validContractBody(body: string) {
  return body.length > 0 && body.length <= 12000 && emailPlainText(body).includes('{{start}}') && emailPlainText(body).includes('{{end}}')
}
