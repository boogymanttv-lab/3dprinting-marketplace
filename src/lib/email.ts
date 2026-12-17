// Email notifications via Resend
// Install: npm install resend
// Docs: https://resend.com/docs

import { classifySendError } from './email-delivery'

const APP_NAME = process.env.NEXT_PUBLIC_APP_NAME ?? '3DPrintingBG'
const APP_URL  = process.env.NEXT_PUBLIC_APP_URL  ?? 'https://www.3dprintingbg.com'
const FROM     = `${APP_NAME} <noreply@3dprintingbg.com>`

// Lazy-load Resend so the app works even without the package installed yet
async function getResend() {
  if (process.env.STRIPE_MODE === 'sandbox') return null
  try {
    const { Resend } = await import('resend')
    return new Resend(process.env.RESEND_API_KEY)
  } catch {
    return null
  }
}

// ─── Templates ───────────────────────────────────────

export interface OrderEmailItem { title: string; quantity: number; price: number }

function itemsListHtml(items: OrderEmailItem[]) {
  return items.map(i => `
    <div style="display: flex; justify-content: space-between; gap: 12px; padding: 8px 0; border-bottom: 1px solid #1a4756;">
      <span style="flex: 1;">${i.title} <span style="color: #80a2ae;">× ${i.quantity}</span></span>
      <span style="font-weight: 700; white-space: nowrap;">€ ${(i.price * i.quantity).toFixed(2)}</span>
    </div>
  `).join('')
}

function orderConfirmationBuyer(data: {
  buyerName: string
  shopName: string
  listingTitle: string
  items: OrderEmailItem[]
  total: number
  orderId: string
}) {
  const itemCount = data.items.reduce((s, i) => s + i.quantity, 0)
  return {
    subject: data.items.length > 1
      ? `Поръчката ти е получена — ${data.items.length} артикула от ${data.shopName}`
      : `Поръчката ти е получена — ${data.listingTitle}`,
    html: `
      <div style="font-family: sans-serif; max-width: 520px; margin: 0 auto; padding: 32px 24px; background: #071d26; color: #d5e6e9; border-radius: 16px;">
        <div style="text-align: center; margin-bottom: 28px;">
          <h1 style="font-size: 22px; font-weight: 900; margin: 8px 0; color: #f08a24;">${APP_NAME}</h1>
        </div>
        <h2 style="font-size: 18px; margin-bottom: 8px;">Здравей, ${data.buyerName}!</h2>
        <p style="color: #80a2ae; margin-bottom: 24px;">Поръчката ти беше получена успешно. Продавачът ще потвърди скоро.</p>
        <div style="background: #0b2a36; border-radius: 12px; padding: 20px; margin-bottom: 24px; border: 1px solid #1a4756;">
          <p style="font-size: 13px; color: #80a2ae; margin: 0 0 8px;">${itemCount} АРТИКУЛА · Магазин: ${data.shopName}</p>
          ${itemsListHtml(data.items)}
          <p style="font-size: 22px; font-weight: 900; color: #f08a24; margin: 12px 0 0;">€ ${data.total.toFixed(2)}</p>
        </div>
        <a href="${APP_URL}/dashboard/my-orders" style="display: block; text-align: center; background: #f08a24; color: #1f1300; padding: 14px 24px; border-radius: 10px; text-decoration: none; font-weight: 700;">Виж поръчката</a>
        <p style="text-align: center; font-size: 12px; color: #80a2ae; margin-top: 24px;">${APP_NAME} · Маркетплейс за 3D принтиране</p>
      </div>
    `,
  }
}

function orderNotificationSeller(data: {
  shopName: string
  buyerName: string
  listingTitle: string
  items: OrderEmailItem[]
  total: number
  orderId: string
}) {
  const itemCount = data.items.reduce((s, i) => s + i.quantity, 0)
  return {
    subject: data.items.length > 1
      ? `Нова поръчка — ${data.items.length} артикула`
      : `Нова поръчка — ${data.listingTitle}`,
    html: `
      <div style="font-family: sans-serif; max-width: 520px; margin: 0 auto; padding: 32px 24px; background: #071d26; color: #d5e6e9; border-radius: 16px;">
        <div style="text-align: center; margin-bottom: 28px;">
          <h1 style="font-size: 22px; font-weight: 900; margin: 8px 0; color: #f08a24;">Нова поръчка!</h1>
        </div>
        <p style="color: #80a2ae; margin-bottom: 24px;">Здравей, <strong>${data.shopName}</strong>! Имаш нова поръчка (${itemCount} бр.) от <strong>${data.buyerName}</strong>.</p>
        <div style="background: #0b2a36; border-radius: 12px; padding: 20px; margin-bottom: 24px; border: 1px solid #1a4756;">
          ${itemsListHtml(data.items)}
          <p style="font-size: 22px; font-weight: 900; color: #f08a24; margin: 12px 0 0;">€ ${data.total.toFixed(2)}</p>
        </div>
        <a href="${APP_URL}/dashboard/orders" style="display: block; text-align: center; background: #f08a24; color: #1f1300; padding: 14px 24px; border-radius: 10px; text-decoration: none; font-weight: 700;">Отиди в Dashboard</a>
      </div>
    `,
  }
}

function orderStatusUpdate(data: {
  buyerName: string
  listingTitle: string
  status: string
  statusLabel: string
  orderId: string
}) {
  return {
    subject: `Поръчката ти: ${data.statusLabel}`,
    html: `
      <div style="font-family: sans-serif; max-width: 520px; margin: 0 auto; padding: 32px 24px; background: #071d26; color: #d5e6e9; border-radius: 16px;">
        <div style="text-align: center; margin-bottom: 24px;">
          <h2 style="font-size: 20px; font-weight: 900; margin: 8px 0;">${data.statusLabel}</h2>
        </div>
        <p style="color: #80a2ae; text-align: center; margin-bottom: 24px;">
          Здравей <strong>${data.buyerName}</strong>! Поръчката ти за <strong>${data.listingTitle}</strong> е с нов статус: <strong style="color: #f08a24;">${data.statusLabel}</strong>.
        </p>
        ${data.status === 'completed' ? `
          <div style="background: rgba(34,197,94,0.1); border: 1px solid rgba(34,197,94,0.3); border-radius: 10px; padding: 16px; text-align: center; margin-bottom: 24px;">
            <p style="color: #22c55e; font-weight: 700; margin: 0;">Поръчката е завършена! Моля, остави отзив.</p>
          </div>
        ` : ''}
        <a href="${APP_URL}/dashboard/orders" style="display: block; text-align: center; background: #f08a24; color: #1f1300; padding: 14px 24px; border-radius: 10px; text-decoration: none; font-weight: 700;">Виж поръчката</a>
      </div>
    `,
  }
}

function listingFlagged(data: { ownerName: string; listingTitle: string; note: string }) {
  return {
    subject: `Обявата ти се нуждае от редакция — ${data.listingTitle}`,
    html: `
      <div style="font-family: sans-serif; max-width: 520px; margin: 0 auto; padding: 32px 24px; background: #071d26; color: #d5e6e9; border-radius: 16px;">
        <div style="text-align: center; margin-bottom: 24px;">
          <h2 style="font-size: 20px; font-weight: 900; margin: 8px 0;">Обявата ти е свалена от екипа ни</h2>
        </div>
        <p style="color: #80a2ae; margin-bottom: 16px;">
          Здравей <strong>${data.ownerName}</strong>! Обявата ти <strong>${data.listingTitle}</strong> беше временно скрита от сайта и се нуждае от редакция.
        </p>
        <div style="background: rgba(234,179,8,0.1); border: 1px solid rgba(234,179,8,0.3); border-radius: 10px; padding: 16px; margin-bottom: 24px;">
          <p style="font-size: 12px; color: #eab308; margin: 0 0 6px; text-transform: uppercase; letter-spacing: 0.5px;">Причина</p>
          <p style="margin: 0;">${data.note}</p>
        </div>
        <p style="color: #80a2ae; margin-bottom: 24px;">След като направиш нужните промени, можеш сам да активираш обявата отново от твоя Dashboard.</p>
        <a href="${APP_URL}/dashboard/listings" style="display: block; text-align: center; background: #f08a24; color: #1f1300; padding: 14px 24px; border-radius: 10px; text-decoration: none; font-weight: 700;">Редактирай обявата</a>
      </div>
    `,
  }
}

// ─── Send functions ───────────────────────────────────

type PaidOrderMail = Parameters<typeof orderConfirmationBuyer>[0] & { to: string }

export function renderPaidOrderEmail(audience: 'buyer' | 'seller', data: PaidOrderMail) {
  const escape = (value: string | null) => (value ?? '').replace(/[&<>"']/g, ch =>
    ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[ch]!)
  const safe = { ...data, buyerName:escape(data.buyerName), shopName:escape(data.shopName),
    listingTitle:escape(data.listingTitle),
    items:data.items.map(item => ({ ...item,title:escape(item.title) })) }
  const template = audience === 'buyer' ? orderConfirmationBuyer(safe) : orderNotificationSeller(safe)
  const orderId = encodeURIComponent(data.orderId)
  const path = audience === 'buyer' ? '/dashboard/my-orders' : '/dashboard/orders'
  return { from:FROM,to:data.to,subject:template.subject,
    html:template.html.replace(APP_URL + path + '"', APP_URL + path + '?order=' + orderId + '#order-' + orderId + '"') }
}

export async function sendPaidOrderEmail(message: ReturnType<typeof renderPaidOrderEmail>, key: string) {
  if (process.env.STRIPE_MODE !== 'live' || process.env.PRINTINGBG_ENABLE_PAID_EMAIL !== 'true') {
    throw new Error('Paid order email sending is disabled.')
  }
  const resend = await getResend()
  if (!resend) throw new Error('Email transport unavailable.')
  const result = await resend.emails.send(message,{ idempotencyKey:key })
  if (result.error) throw classifySendError(result.error)
  if (!result.data?.id) throw new Error('Email transport failed.')
}

// ─── Legal mail (Mission 005J Phase 4) ───
export function renderLegalMail(d: { to: string; subject: string; body: string }) {
  const esc = (v: string) => v.replace(/[&<>"']/g, ch => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[ch]!)
  return { from: FROM, to: d.to, subject: d.subject.replace(/[\r\n]+/g, ' ').slice(0, 200),
    html: `<div style="font-family:Inter,Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#1f1300;white-space:pre-wrap">${esc(d.body)}</div>` }
}
export async function sendLegalMail(message: ReturnType<typeof renderLegalMail>, key: string) {
  if (process.env.STRIPE_MODE !== 'live' || process.env.PRINTINGBG_ENABLE_LEGAL_EMAIL !== 'true') throw new Error('Legal email sending is disabled.')
  const resend = await getResend()
  if (!resend) throw new Error('Email transport unavailable.')
  const result = await resend.emails.send(message, { idempotencyKey: key })
  if (result.error) throw classifySendError(result.error)
  if (!result.data?.id) throw new Error('Email transport failed.')
}

// ─── Invoices / credit notes (Mission 005J Phase 3) ───
export type InvoiceMail = { to: string; docType: 'invoice' | 'credit_note'; number: string; shopName: string; net: string; vat: string; gross: string }
export function renderInvoiceEmail(d: InvoiceMail) {
  const esc = (v: string) => v.replace(/[&<>"']/g, ch => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[ch]!)
  const kind = d.docType === 'invoice' ? 'Фактура' : 'Кредитно известие'
  return { from: FROM, to: d.to, subject: `${kind} ${d.number} — ${APP_NAME}`,
    html: `<div style="font-family:Inter,Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#1f1300">
      <h2 style="margin:0 0 12px">${kind} ${esc(d.number)}</h2>
      <p style="margin:0 0 12px">Магазин: ${esc(d.shopName)}</p>
      <p style="margin:0 0 4px">Нето: ${esc(d.net)} €</p><p style="margin:0 0 4px">ДДС: ${esc(d.vat)} €</p><p style="margin:0 0 16px"><strong>Общо: ${esc(d.gross)} €</strong></p>
      <a href="${APP_URL}/dashboard/invoices" style="display:block;text-align:center;background:#f08a24;color:#1f1300;padding:14px 24px;border-radius:10px;text-decoration:none;font-weight:700;">Виж в Таблото</a></div>` }
}
export async function sendInvoiceEmail(message: ReturnType<typeof renderInvoiceEmail>, key: string) {
  if (process.env.STRIPE_MODE !== 'live' || process.env.PRINTINGBG_ENABLE_INVOICE_EMAIL !== 'true') throw new Error('Invoice email sending is disabled.')
  const resend = await getResend()
  if (!resend) throw new Error('Email transport unavailable.')
  const result = await resend.emails.send(message, { idempotencyKey: key })
  if (result.error) throw classifySendError(result.error)
  if (!result.data?.id) throw new Error('Email transport failed.')
}

export async function sendOrderConfirmation(
  buyerEmail: string,
  sellerEmail: string,
  data: {
    buyerName: string
    shopName: string
    listingTitle: string
    items: OrderEmailItem[]
    total: number
    orderId: string
  }
) {
  const resend = await getResend()
  if (!resend) return

  const buyerTpl  = orderConfirmationBuyer(data)
  const sellerTpl = orderNotificationSeller({ ...data, shopName: data.shopName })

  await Promise.all([
    resend.emails.send({ from: FROM, to: buyerEmail,  ...buyerTpl  }),
    resend.emails.send({ from: FROM, to: sellerEmail, ...sellerTpl }),
  ])
}

export async function sendStatusUpdate(
  buyerEmail: string,
  data: {
    buyerName: string
    listingTitle: string
    status: string
    statusLabel: string
    orderId: string
    trackingNumber?: string
  }
) {
  const resend = await getResend()
  if (!resend) return

  const tpl = orderStatusUpdate(data)
  await resend.emails.send({ from: FROM, to: buyerEmail, ...tpl })
}

export async function sendPlanChanged(
  ownerEmail: string,
  data: { ownerName: string; shopName: string; planName: string; maxListings: number | null; hiddenCount: number }
) {
  const resend = await getResend()
  if (!resend) return

  const limitText = data.maxListings === null ? 'безлимитни обяви' : `до ${data.maxListings} активни обяви`
  const html = `
    <div style="font-family: sans-serif; max-width: 520px; margin: 0 auto; padding: 32px 24px; background: #071d26; color: #d5e6e9; border-radius: 16px;">
      <div style="text-align: center; margin-bottom: 24px;">
        <h2 style="font-size: 20px; font-weight: 900; margin: 8px 0;">Планът на магазина ти е сменен</h2>
      </div>
      <p style="color: #80a2ae; margin-bottom: 16px;">
        Здравей <strong>${data.ownerName}</strong>! Магазин <strong>${data.shopName}</strong> вече е на план <strong style="color: #f08a24;">${data.planName}</strong> (${limitText}).
      </p>
      ${data.hiddenCount > 0 ? `
        <div style="background: rgba(234,179,8,0.1); border: 1px solid rgba(234,179,8,0.3); border-radius: 10px; padding: 16px; margin-bottom: 24px;">
          <p style="margin: 0;"><strong>${data.hiddenCount}</strong> от обявите ти бяха скрити от сайта, защото надвишават лимита на плана. Не са изтрити — надгради плана, за да ги покажеш отново, или избери кои да останат активни от „Мои обяви“.</p>
        </div>
      ` : ''}
      <a href="${APP_URL}/plans" style="display: block; text-align: center; background: #f08a24; color: #1f1300; padding: 14px 24px; border-radius: 10px; text-decoration: none; font-weight: 700; margin-bottom: 10px;">Надгради плана</a>
      <a href="${APP_URL}/dashboard/listings" style="display: block; text-align: center; color: #f08a24; padding: 10px; text-decoration: none; font-weight: 600;">Към „Мои обяви“</a>
    </div>
  `
  await resend.emails.send({
    from: FROM,
    to: ownerEmail,
    subject: `Планът на ${data.shopName} е сменен на ${data.planName}`,
    html,
  })
}

function escapeHtml(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

// Масово съобщение от админ панела. Праща се на порции по 100 (Resend batch API),
// всеки получател получава собствено писмо (адресите не се виждат помежду си).
export async function sendBroadcast(
  recipients: string[],
  subject: string,
  message: string,
  unsubscribeUrls: Map<string, string>
): Promise<{ sent: number; failed: number }> {
  // G2: marketing mail can never be sent without a per-recipient unsubscribe link (callers cannot bypass consent handling by omitting it).
  if (recipients.some(to => !/^https:\/\//.test(unsubscribeUrls?.get(to) ?? ''))) throw new Error('unsubscribe_link_required')
  const resend = await getResend()
  if (!resend) return { sent: 0, failed: recipients.length }

  const body = escapeHtml(message).replace(/\n/g, '<br>')
  const html = `
    <div style="font-family: sans-serif; max-width: 520px; margin: 0 auto; padding: 32px 24px; background: #071d26; color: #d5e6e9; border-radius: 16px;">
      <div style="text-align: center; margin-bottom: 24px;">
        <h1 style="font-size: 22px; font-weight: 900; margin: 8px 0; color: #f08a24;">${APP_NAME}</h1>
      </div>
      <h2 style="font-size: 18px; margin-bottom: 12px;">${escapeHtml(subject)}</h2>
      <div style="color: #d4d2e0; line-height: 1.6; margin-bottom: 24px;">${body}</div>
      <a href="${APP_URL}" style="display: block; text-align: center; background: #f08a24; color: #1f1300; padding: 14px 24px; border-radius: 10px; text-decoration: none; font-weight: 700;">Към сайта</a>
      <p style="text-align: center; font-size: 11px; color: #80a2ae; margin-top: 24px;">
        Получаваш това съобщение, защото имаш регистрация в ${APP_NAME}. Ако не искаш да получаваш съобщения, пиши ни в отговор на този имейл.
      </p>
    </div>
  `

  let sent = 0
  let failed = 0
  for (let i = 0; i < recipients.length; i += 100) {
    const chunk = recipients.slice(i, i + 100)
    try {
      const { error } = await resend.batch.send(
        chunk.map(to => {
          const u = unsubscribeUrls.get(to)
          // G2: with consent enforcement on, every message carries a one-click unsubscribe link and header.
          return u ? { from: FROM, to, subject, html: html.replace(/<\/div>\s*$/, `<p style="text-align:center;font-size:11px"><a href="${u}" style="color:#80a2ae">Отпиши се от маркетингови съобщения</a></p></div>`),
            headers: { 'List-Unsubscribe': `<${u}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } } : { from: FROM, to, subject, html }
        })
      )
      if (error) failed += chunk.length
      else sent += chunk.length
    } catch {
      failed += chunk.length
    }
    // Resend лимит ~2 заявки/сек
    if (i + 100 < recipients.length) await new Promise(r => setTimeout(r, 600))
  }
  return { sent, failed }
}

export async function sendListingFlagged(
  ownerEmail: string,
  data: { ownerName: string; listingTitle: string; note: string }
) {
  const resend = await getResend()
  if (!resend) return

  const tpl = listingFlagged(data)
  await resend.emails.send({ from: FROM, to: ownerEmail, ...tpl })
}
