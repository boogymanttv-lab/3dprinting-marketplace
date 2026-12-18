import type { SupabaseClient } from '@supabase/supabase-js'
import { queueLegalMail } from '@/lib/foundation/legal-mail'

// Mission 005J D51: order complaints (buyer -> seller, admin queue). Pure helpers + the notice flush into the EXISTING legal e-mail outbox.
// The 48 h / 72 h targets are internal goals (legal_rules.order_complaints.config); nothing here limits the buyer's legal rights.
export const COMPLAINT_CATEGORIES = { defect: 'Дефект на изделието', not_received: 'Не е получено', not_as_described: 'Не отговаря на описанието', other: 'Друго' } as const
export type ComplaintCategory = keyof typeof COMPLAINT_CATEGORIES
export const COMPLAINT_STATUS: Record<string, string> = { open: 'Очаква отговор', answered: 'Има отговор', escalated: 'При администратор', closed: 'Приключена' }
export const EVIDENCE_MAX_BYTES = 5 * 1024 * 1024
export const EVIDENCE_MAX_FILES = 8

export function parseSubmit(input: unknown) {
  const b = input as Record<string, unknown> | null
  const order = typeof b?.order_id === 'string' && /^[0-9a-f-]{36}$/i.test(b.order_id) ? b.order_id : null
  const category = typeof b?.category === 'string' && b.category in COMPLAINT_CATEGORIES ? (b.category as ComplaintCategory) : null
  const text = typeof b?.body === 'string' ? b.body.trim() : ''
  if (!order || !category || text.length < 10 || text.length > 3000) return null
  return { order, category, body: text }
}

/** Content sniffing (the declared type is never trusted): PNG, JPEG, WebP, PDF, at most 5 MB. */
export function sniffEvidence(bytes: Uint8Array): { mime: string; ext: string } | null {
  if (bytes.length < 12 || bytes.length > EVIDENCE_MAX_BYTES) return null
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return { mime: 'image/png', ext: 'png' }
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return { mime: 'image/jpeg', ext: 'jpg' }
  if (String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' && String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP') return { mime: 'image/webp', ext: 'webp' }
  if (String.fromCharCode(...bytes.slice(0, 5)) === '%PDF-') return { mime: 'application/pdf', ext: 'pdf' }
  return null
}

export type ComplaintNotice = { event_id: string; complaint_id: string; action: string; actor_role: string; note: string | null; order_id: string; buyer_email: string | null; seller_email: string | null }

/** Who is told about an event, and what. Neutral Bulgarian texts: they report facts and never decide a legal right. Internal reminders/escalations do not mail the admin (Resend Free quota):
 *  the administrator sees escalated cases in the queue. */
export function noticesFor(n: ComplaintNotice): { party: 'buyer' | 'seller'; subject: string; body: string }[] {
  const ref = n.order_id.slice(0, 8), url = (p: string) => `${(process.env.NEXT_PUBLIC_SITE_URL ?? 'https://www.3dprintingbg.com').replace(/\/$/, '')}${p}`
  const buyerLink = url('/dashboard/my-orders?order=' + n.order_id), sellerLink = url('/dashboard/orders?order=' + n.order_id)
  const both = (subject: string, text: string) => [{ party: 'buyer' as const, subject, body: `${text}\n\nПоръчка ${ref}: ${buyerLink}` }, { party: 'seller' as const, subject, body: `${text}\n\nПоръчка ${ref}: ${sellerLink}` }]
  switch (n.action) {
    case 'submitted': return [{ party: 'buyer', subject: 'Получихме рекламацията ти', body: `Рекламацията за поръчка ${ref} е записана и производителят е уведомен. Ще те уведомим при отговор.\n${buyerLink}` },
      { party: 'seller', subject: 'Нова рекламация по поръчка', body: `Купувач подаде рекламация по поръчка ${ref}. Отговори от Табло → Поръчки.\n${sellerLink}` }]
    case 'responded': return [{ party: 'buyer', subject: 'Отговор по твоята рекламация', body: `Производителят отговори по рекламацията за поръчка ${ref}. Прочети отговора в поръчката.\n${buyerLink}` }]
    case 'reminded': return [{ party: 'seller', subject: 'Напомняне: рекламация без отговор', body: `Рекламацията по поръчка ${ref} още няма отговор. Моля, отговори възможно най-скоро.\n${sellerLink}` }]
    case 'escalated': return both('Рекламацията е насочена към администратор', `Рекламацията по поръчка ${ref} е насочена към администратор за преглед.`)
    case 'admin_decision': return both('Решение на администратор по рекламация', `Администратор записа решение по рекламацията за поръчка ${ref}. Прочети го в поръчката.`)
    case 'closed': return n.actor_role === 'buyer' ? [{ party: 'seller', subject: 'Рекламация е приключена', body: `Купувачът приключи рекламацията по поръчка ${ref}.\n${sellerLink}` }] : []
    default: return []
  }
}

/** Queues the e-mails of events not notified yet into the existing legal outbox. Idempotent: the dedupe key is per event and recipient, an event is marked only after queueing, so a crash
 *  between the two repeats the (deduplicated) enqueue. Sending itself is the existing legal-mail worker (rule + env gated, provider quota and daily budget aware). */
export async function flushComplaintNotices(admin: SupabaseClient, limit = 20) {
  // The interface alone never authorizes legal mail. Leave pending events for a reviewed rollout.
  if (process.env.PRINTINGBG_COMPLAINTS_UI === 'on') {
    const { ruleEnabled } = await import('@/lib/foundation/rules')
    if (!(await ruleEnabled('order_complaints'))) return { queued: 0, marked: 0 }
  }
  const { data } = await admin.rpc('order_complaint_pending_notices', { p_limit: limit }).throwOnError()
  let queued = 0, marked = 0
  for (const n of (data ?? []) as ComplaintNotice[]) {
    for (const m of noticesFor(n)) {
      const to = m.party === 'buyer' ? n.buyer_email : n.seller_email
      if (await queueLegalMail(admin, { dedupe: `ocev:${n.event_id}:${m.party}`, kind: 'order_complaint', to, subject: m.subject, body: m.body })) queued++
    }
    const { data: ok } = await admin.rpc('order_complaint_mark_notified', { p_event: n.event_id }).throwOnError()
    if (ok) marked++
  }
  return { queued, marked }
}

/** The scheduled task: mark reminders/escalations (SQL), then queue every pending notice. */
export async function runComplaintSweep(admin: SupabaseClient) {
  const { data } = await admin.rpc('order_complaints_sweep').throwOnError()
  return { sweep: data as { reminded: number; escalated: number }, ...(await flushComplaintNotices(admin, 50)) }
}
