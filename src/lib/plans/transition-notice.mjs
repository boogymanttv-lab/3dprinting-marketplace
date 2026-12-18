/** @typedef {{intro?: string, currentLimit?: number|null, futureLimit?: number|null, affected?: number, startDate?: string, endDate?: string, test?: boolean}} NoticeOptions */
export const DEFAULT_NOTICE_INTRO = 'Обновяваме абонаментните планове на 3DPrintingBG. До края на преходния период запазваш настоящите си права и активни обяви.'
const escapeHtml = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const limit = n => n == null ? 'Неограничени' : String(n)
/** Render a preview or a personalized notice. Dates are supplied only after an approved start.
 * @param {NoticeOptions} options */
export function renderTransitionNotice(options = {}) {
  const { intro = DEFAULT_NOTICE_INTRO, currentLimit, futureLimit, affected, startDate, endDate, test = false } = options
  const plans = [['Free','0 €','3'],['Build','4,99 €','10'],['Build Pro','9,90 €','25'],['Business','24,90 €','Неограничени']]
  const dates = test ? 'Примерен период: 01.01.2030 – 31.01.2030. Тези дати са само за тест.' :
    startDate && endDate ? 'Преходен период: ' + startDate + ' – ' + endDate + '.' : 'Датите ще бъдат посочени след официалното определяне на периода.'
  const limits = 'Текущ лимит: ' + limit(currentLimit) + '. Бъдещ лимит: ' + limit(futureLimit) + '.' +
    (affected == null ? '' : ' Обяви над бъдещия лимит: ' + affected + '.')
  const guidance = 'Разполагаш с 31-дневен гратисен период, през който запазваш текущите си права. При по-късна потвърдена доставка срокът се удължава до поне 30 пълни дни след доставката. Можеш да избереш кои обяви да останат активни или да надградиш плана. Обявите над лимита ще бъдат скрити след периода, когато платените планове са достъпни за покупка, и няма да бъдат изтрити.'
  const url = 'https://www.3dprintingbg.com/dashboard/subscription'
  const rows = plans.map(([name,price,cap]) => '<tr><td style="padding:10px;border-bottom:1px solid #e1dfd9">'+escapeHtml(name)+'</td><td style="padding:10px;border-bottom:1px solid #e1dfd9">'+escapeHtml(price)+'</td><td style="padding:10px;border-bottom:1px solid #e1dfd9">'+escapeHtml(cap)+'</td></tr>').join('')
  const html = `<!doctype html><html lang="bg"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>@media(max-width:480px){.pad{padding:18px!important}td,th{font-size:13px!important}}</style></head>
<body style="margin:0;background:#f4f3ef;font-family:Arial,Helvetica,sans-serif;color:#191919"><table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:20px 8px"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background:#fff;border:1px solid #e1dfd9;border-radius:10px"><tr><td class="pad" style="padding:28px 32px">
<div style="border-bottom:2px solid #7a5a1e;padding-bottom:16px"><img src="https://www.3dprintingbg.com/icon-192.png" width="32" height="32" alt="" style="vertical-align:middle;border:0"> <strong style="font-size:20px;vertical-align:middle">3DPrintingBG</strong></div>
${test ? '<p style="color:#7a5a1e;font-size:13px;font-weight:bold">ТЕСТОВО ПРЕДИЗВЕСТИЕ · без промяна на план или срок</p>' : ''}
<h1 style="font-size:24px;line-height:1.25;margin:22px 0 12px">Промени в абонаментните планове</h1>
<p style="line-height:1.6">${escapeHtml(intro)}</p><p style="line-height:1.6">${escapeHtml(limits)}</p>
<table style="width:100%;border-collapse:collapse;font-size:14px;text-align:left"><thead><tr style="background:#f4f3ef"><th style="padding:10px">План</th><th style="padding:10px">На месец</th><th style="padding:10px">Активни обяви</th></tr></thead><tbody>${rows}</tbody></table>
<p style="line-height:1.6">${escapeHtml(dates)}</p><p style="line-height:1.6">${escapeHtml(guidance)}</p>
<p style="margin:22px 0"><a href="${url}" style="display:inline-block;background:#191919;color:#fff;text-decoration:none;padding:12px 18px;border-radius:6px;font-weight:bold">Управление на абонамента</a></p>
<p style="font-size:14px"><a href="https://www.3dprintingbg.com/dashboard/listings/limit" style="color:#555">Избор на активни обяви</a></p>
<p style="border-top:1px solid #e1dfd9;padding-top:14px;font-size:13px;color:#555">Въпроси? <a href="https://www.3dprintingbg.com/help" style="color:#555">Свържи се с платформата</a></p>
</td></tr></table></td></tr></table></body></html>`
  return { subject: (test ? '[ТЕСТ] ' : '') + 'Промени в абонаментните планове на 3DPrintingBG', html,
    text: [test ? 'ТЕСТОВО ПРЕДИЗВЕСТИЕ' : '',intro,limits,...plans.map(p=>p.join(' · ')),dates,guidance,url].filter(Boolean).join('\n\n') }
}

/** Validate a calendar date and calculate the 31-day end without browser timezone shifts.
 * @param {string} start */
export function noticeDates(start) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) return null
  const d = new Date(start + 'T12:00:00Z')
  if (!Number.isFinite(d.getTime()) || d.toISOString().slice(0,10) !== start) return null
  const end = new Date(d.getTime() + 31 * 86400000).toISOString().slice(0,10)
  const display = s => s.split('-').reverse().join('.')
  return { start, end, startLabel: display(start), endLabel: display(end) }
}
