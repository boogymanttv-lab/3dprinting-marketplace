import type { SupabaseClient } from '@supabase/supabase-js'
import { queueLegalMail } from '@/lib/foundation/legal-mail'
import { ruleConfig } from '@/lib/foundation/rules'

// Mission 005J D52: producer confirmation. The 30-day window (rule `seller_confirmation`, config window_days) counts from the OFFICIAL NOTIFICATION (case.notified_at, written when the
// administrator starts the procedure). Reminders and the overdue flag only inform; nothing here limits a shop, a listing or a payment right, and Stripe's entity type never sets a legal status
// (it only raises a review reason). Cards for producers who are not confirmed + Stripe-complete stay governed by the existing rule `card_requires_confirmed_seller`.
export const REASON_LABELS: Record<string, string> = { not_declared: 'Няма декларирани тип и данни', stripe_not_complete: 'Stripe верификацията не е завършена', stripe_problem: 'Проблем със Stripe акаунта',
  entity_type_mismatch: 'Типът в Stripe се различава от декларирания', no_profile: 'Липсва профил', deadline_passed: 'Срокът е изтекъл (само сигнал, без ограничение)', notice_failed: 'Известието не е доставено — срокът още не тече', notice_conflict: 'Противоречиви данни за доставката след старт на срока — нужен е преглед' }
export const CASE_STATUS: Record<string, string> = { awaiting_seller: 'Очаква действие от производителя', needs_review: 'Нужен е преглед (несъответствие)', ready_for_review: 'Готов за потвърждение', confirmed: 'Потвърден', closed: 'Приключен без потвърждение' }
export const DECISIONS = ['confirm', 'request_info', 'close', 'resend_notice', 'resolve_notice_conflict'] as const
export const NOTICE_STATE: Record<string, string> = { pending_notice: 'Известието предстои', queued: 'Известието е на опашка', sent: 'Известието е изпратено', delayed: 'Доставката на известието се забавя', bounced: 'Известието е върнато (bounce)', delivered: 'Известието е доставено', failed: 'Известието не е доставено' }
export const NOTICE_BASES = ['queued', 'sent', 'delivered'] as const

export async function verificationConfig() {
  const c = await ruleConfig('seller_confirmation')
  const days = Number(c.window_days), rem = Array.isArray(c.reminder_days) ? (c.reminder_days as unknown[]).map(Number).filter(n => Number.isInteger(n) && n > 0 && n < 365) : [15, 7, 1]
  // When the 30 days start is a legal question (open until confirmed): 'sent' = the provider accepted the mail (default); 'delivered' needs a delivery confirmation; 'queued' is NOT recommended and only exists for completeness.
  const basis = (NOTICE_BASES as readonly string[]).includes(String(c.notice_basis)) ? String(c.notice_basis) : 'sent'
  return { windowDays: Number.isInteger(days) && days >= 1 && days <= 365 ? days : 30, reminderDays: rem.length ? rem : [15, 7, 1], noticeBasis: basis }
}

export type VerificationNotice = { event_id: string; case_id: string; action: string; note: string | null; shop_id: string; deadline_at: string | null; owner_email: string | null }
const date = (v: string | null) => v ? new Date(v).toLocaleDateString('bg-BG', { day: '2-digit', month: '2-digit', year: 'numeric' }) : 'датата в настройките'
/** Neutral texts: they ask for information and give dates; they promise no legal outcome and announce no automatic sanction. */
export function verificationMail(n: VerificationNotice): { subject: string; body: string } | null {
  const link = `${(process.env.NEXT_PUBLIC_SITE_URL ?? 'https://www.3dprintingbg.com').replace(/\/$/, '')}/dashboard`, until = date(n.deadline_at)
  switch (n.action) {
    case 'notified': return { subject: 'Потвърди статута на магазина си', body: `Моля, потвърди статута на магазина си: декларирай типа си и завърши проверката в Stripe от настройките.\nСрокът от ${n.note?.match(/\d+/)?.[0] ?? 30} дни започва да тече от получаването на това известие.\n${link}` }
    case 'reminded': return { subject: 'Напомняне: потвърждение на статута', body: `Остава ти време до ${until}, за да потвърдиш статута на магазина си (${n.note ?? ''}).\n${link}` }
    case 'overdue': return { subject: 'Срокът за потвърждение изтече', body: `Срокът за потвърждение на статута (${until}) изтече. Администратор ще прегледа случая. Магазинът ти не е ограничен автоматично. Можеш да допълниш данните си от настройките.\n${link}` }
    case 'confirmed': return { subject: 'Статутът на магазина е потвърден', body: 'Администратор потвърди статута на магазина ти. Благодарим ти!' }
    case 'info_requested': return { subject: 'Нужна е допълнителна информация', body: `Администратор поиска допълнителна информация за статута на магазина ти:\n\n${n.note ?? ''}\n\nСрок: ${until}.\n${link}` }
    default: return null
  }
}

/** Queues the notices of events not notified yet into the existing legal outbox (dedupe per event; marked after queueing, so a crash repeats a deduplicated enqueue). */
export async function flushVerificationNotices(admin: SupabaseClient, limit = 20) {
  const { data } = await admin.rpc('seller_verification_pending_notices', { p_limit: limit }).throwOnError()
  let queued = 0, marked = 0
  for (const n of (data ?? []) as VerificationNotice[]) {
    const m = verificationMail(n)
    if (m && await queueLegalMail(admin, { dedupe: `svev:${n.event_id}`, kind: 'seller_verification', to: n.owner_email, subject: m.subject, body: m.body })) queued++
    const { data: ok } = await admin.rpc('seller_verification_mark_notified', { p_event: n.event_id }).throwOnError(); if (ok) marked++
  }
  return { queued, marked }
}

/** The scheduled task: re-evaluate open cases, remind, flag overdue (SQL), then queue the notices. */
export async function runVerificationSweep(admin: SupabaseClient) {
  const cfg = await verificationConfig()
  if (cfg.noticeBasis !== 'delivered' || cfg.windowDays !== 30) return { skipped: 1 }
  const { data } = await admin.rpc('seller_verification_sweep', { p_reminder_days: cfg.reminderDays, p_basis: cfg.noticeBasis }).throwOnError()
  return { sweep: data as { changed: number; reminded: number; overdue: number; started: number }, ...(await flushVerificationNotices(admin, 50)) }
}
