import { applyAvailablePlanNotices } from './notice-release'
import { budgetEnabled, sendWithBudget } from '@/lib/email-budget'
import { classifySendError, guardHoldUntil, MailDeferred, MailPermanent, recipientAllowed } from '../email-delivery'
import type { SupabaseClient } from '@supabase/supabase-js'
import { syncPublicListings } from '@/lib/cache-sync'
import { catalogPlan } from '@/lib/plans/catalog'
import { eligibleEmail } from '@/lib/email-composition'

// Delivery of plan notifications (Mission 005G). The rows are created by the database (plan_notify, plan_notifications_schedule,
// plan_transition_*) with a unique dedupe key, so a notification exists once no matter how often the scheduler or a webhook runs.
// This module only renders and sends them: claim with a lease -> send -> record the result; transient errors are retried with back-off.

export type PlanNotificationKind = 'transition_notice' | 'grace_started' | 'grace_15d' | 'grace_7d' | 'grace_24h' | 'limit_applied' | 'listings_hidden' |
  'upgrade_ok' | 'subscription_expiring' | 'payment_failed' | 'purchase_ok' | 'downgrade_scheduled' | 'downgrade_reminder' |
  'payment_recovered' | 'subscription_canceled'

export type PlanMail = { to: string; subject: string; html: string; text: string }
export type PlanTransport = (message: PlanMail, idempotencyKey: string) => Promise<void>

type Claimed = { id: string; shop_id: string; user_id: string; kind: PlanNotificationKind; payload: Record<string, unknown>; lease: string; attempts: number }

const APP_URL = process.env.NEXT_PUBLIC_APP_URL ?? 'https://www.3dprintingbg.com'
const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!)
const num = (v: unknown) => (typeof v === 'number' ? v : Number(v))
const date = (v: unknown) => (v ? new Date(String(v)).toLocaleDateString('bg-BG', { day: 'numeric', month: 'long', year: 'numeric' }) : '')
const cap = (v: unknown) => (v === null || v === undefined ? 'без ограничение' : String(v))

// The wording lives here, in one place. Payload values come from the database; every one is escaped.
export function renderPlanNotification(kind: PlanNotificationKind, payload: Record<string, unknown>): { subject: string; title: string; body: string; href: string } {
  const affected = num(payload.affected ?? 0)
  const left = num(payload.days_left ?? 0)
  // 005H rows carry only plan_id: the name and the limit come from the catalog (one source of truth).
  const plan = catalogPlan(String(payload.plan_id ?? ''))
  if (plan) payload = { plan_name: plan.name, max_listings: plan.maxListings, ...payload }
  switch (kind) {
    case 'transition_notice': return { subject: 'Предизвестие за плановете', title: 'Предизвестие', body: '', href: '/dashboard/subscription' }
    case 'grace_started':
      return { subject: 'Предстоят промени в абонамента на магазина ти', title: 'Започна преходен период',
        body: `Преходният период е до ${date(payload.ends_at)}. Дотогава обявите ти остават активни. После лимитът на активни обяви става ${cap(payload.future_cap)}. Засегнати обяви: ${affected}. Можеш сам да избереш кои да останат активни или да разгледаш плановете.`, href: '/dashboard/listings/limit' }
    case 'grace_15d': case 'grace_7d': case 'grace_24h': {
      const label = kind === 'grace_15d' ? '15 дни' : kind === 'grace_7d' ? '7 дни' : '24 часа'
      return { subject: `Остават ${label} до новия лимит на обявите`, title: `Остават ${label}`,
        body: `След ${left > 0 ? `${left} ${left === 1 ? 'ден' : 'дни'}` : label} (${date(payload.ends_at)}) лимитът става ${cap(payload.future_cap)} активни обяви. Засегнати обяви: ${affected}. Избери кои да останат активни.`, href: '/dashboard/listings/limit' }
    }
    case 'limit_applied':
      return { subject: 'Новият лимит на обявите е в сила', title: 'Новият лимит е в сила',
        body: `Лимитът на активните ти обяви е ${cap(payload.future_cap ?? payload.cap)}. Нищо не е изтрито.`, href: '/dashboard/listings' }
    case 'listings_hidden':
      return { subject: `${num(payload.hidden ?? affected)} от обявите ти са скрити поради лимита`, title: 'Скрити обяви',
        body: `Скрихме ${num(payload.hidden ?? affected)} обяви, защото надвишават лимита на плана ти. Не са изтрити: пазим снимки, цени, поръчки и отзиви. Върни ги с един клик, когато планът ти позволява.`, href: '/dashboard/listings?status=limit_hidden' }
    case 'upgrade_ok':
      return { subject: 'Абонаментът ти е активиран', title: 'Абонаментът е активен',
        body: `Планът ${String(payload.plan_name ?? "")} е активен${payload.until ? ` до ${date(payload.until)}` : ''}. Лимитът ти е ${cap(payload.max_listings)} активни обяви.`, href: '/dashboard/listings' }
    case 'subscription_expiring':
      return { subject: 'Абонаментът ти изтича', title: 'Абонаментът изтича',
        body: `Абонаментът ти ще приключи на ${date(payload.until)} и няма да се поднови. След това важи лимитът на безплатния план; обявите над него се скриват, не се изтриват.`, href: '/plans' }
    case 'payment_failed':
      return { subject: 'Плащането за абонамента не успя', title: 'Неуспешно плащане',
        body: `Не успяхме да получим плащането за абонамента ти. Платеният ти период остава в сила${payload.until ? ` до ${date(payload.until)}` : ''}. Обнови начина на плащане или плати фактурата, за да запазиш плана си.`, href: '/dashboard/subscription' }
    case 'purchase_ok':
      return { subject: 'Абонаментът ти е активен', title: 'Благодарим за плащането',
        body: `Планът ${String(payload.plan_name ?? '')} е активен до ${date(payload.until)} и се подновява автоматично всеки месец. Лимитът ти е ${cap(payload.max_listings)} активни обяви.`, href: '/dashboard/subscription' }
    case 'downgrade_scheduled':
      return { subject: 'Смяната на плана е насрочена', title: 'Насрочена смяна на плана',
        body: `От ${date(payload.effective_at)} планът ти става ${String(payload.plan_name ?? '')} (${cap(payload.max_listings)} активни обяви). Дотогава запазваш всичко платено. Засегнати обяви: ${affected}. Можеш да избереш кои да останат активни или да откажеш смяната.`, href: '/dashboard/subscription' }
    case 'downgrade_reminder':
      return { subject: `Планът ти се сменя на ${date(payload.effective_at)}`, title: 'Предстои смяна на плана',
        body: `На ${date(payload.effective_at)} планът ти става ${String(payload.plan_name ?? '')} с лимит ${cap(payload.max_listings)} активни обяви. Засегнати обяви: ${affected}. Обявите над лимита ще бъдат скрити, не изтрити.`, href: '/dashboard/subscription' }
    case 'payment_recovered':
      return { subject: 'Плащането е получено', title: 'Абонаментът е възстановен',
        body: `Получихме плащането. Планът ${String(payload.plan_name ?? '')} е активен до ${date(payload.until)}.`, href: '/dashboard/subscription' }
    case 'subscription_canceled':
      return { subject: 'Абонаментът ти приключи', title: 'Абонаментът приключи',
        body: `Платеният ти период приключи. Магазинът е на план Free (${cap(payload.max_listings ?? 3)} активни обяви); обявите над лимита са скрити, не изтрити. Можеш да избереш план отново по всяко време.`, href: '/plans' }
  }
}

export function planMail(to: string, kind: PlanNotificationKind, payload: Record<string, unknown>): PlanMail {
  const m = renderPlanNotification(kind, payload)
  const url = APP_URL + m.href
  const safeBody = m.body.replace(/[&<>]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[ch]!)
  const html = `<div style="font-family:system-ui,sans-serif;max-width:520px;margin:0 auto;padding:24px;color:#1b1b1b"><h2 style="margin:0 0 12px">${esc(m.title)}</h2><p style="line-height:1.55">${safeBody}</p><p><a href="${url}" style="color:#1b1b1b;font-weight:600">Отвори в 3DPrintingBG</a></p></div>`
  return { to, subject: m.subject, html, text: `${m.title}\n\n${m.body}\n\n${url}` }
}

// Real sending through Resend. Disabled unless the flag is on, and never used in Sandbox (a test transport is injected there).
export async function sendPlanMail(message: PlanMail, key: string) {
  if (process.env.STRIPE_MODE !== 'live' || process.env.PRINTINGBG_PLAN_NOTIFICATIONS !== 'true') throw new Error('Plan notification sending is disabled.')
  const { Resend } = await import('resend')
  const resend = new Resend(process.env.RESEND_API_KEY)
  await sendWithBudget({ source: 'plan_notification', priority: 'high', key }, async () => {
    const result = await resend.emails.send({ from: `${process.env.NEXT_PUBLIC_APP_NAME ?? '3DPrintingBG'} <noreply@3dprintingbg.com>`, ...message }, { idempotencyKey: key })
    if (result.error) throw classifySendError(result.error)
    if (!result.data?.id) throw new Error('Email transport failed.')
    return result
  }, r => r.data?.id ?? null)
}

export type DrainReport = { claimed: number; sent: number; testSent: number; retry: number; failed: number; skipped: number; unconfirmed: number; deferred: number }

// Sends what is due. `transport` is injected in tests (Sandbox must use one, Production must not): a mode mismatch refuses to run.
export async function drainPlanNotifications(db: SupabaseClient, options: { transport?: PlanTransport; limit?: number; now?: Date } = {}): Promise<DrainReport> {
  const sandbox = process.env.STRIPE_MODE === 'sandbox'
  if (sandbox !== Boolean(options.transport) || (!sandbox && (process.env.STRIPE_MODE !== 'live' || process.env.PRINTINGBG_PLAN_NOTIFICATIONS !== 'true'))) {
    throw new Error('Plan notification worker mode mismatch.')
  }
  const report: DrainReport = { claimed: 0, sent: 0, testSent: 0, retry: 0, failed: 0, skipped: 0, unconfirmed: 0, deferred: 0 }
  let holdUntil: Date | null = null // the provider refused for a while: the rest of this batch is handed back unsent
  const { data } = await db.rpc('claim_plan_notifications', { p_limit: options.limit ?? 10, ...(options.now ? { p_now: options.now.toISOString() } : {}) }).throwOnError()
  for (const job of (data ?? []) as Claimed[]) {
    report.claimed++
    let result: 'sent' | 'test_sent' | 'retry' | 'failed' | 'skipped' | 'defer' = 'retry'
    let error: string | undefined
    let until: Date | null = holdUntil
    if (until) result = 'defer'
    else {
      try {
        let message: PlanMail | null = null
        if (job.kind === 'transition_notice') {
          if (!sandbox && !budgetEnabled()) throw new MailDeferred(guardHoldUntil(), 'email budget required')
          const { data: notice, error: noticeError } = await db.rpc('plan_notice_payload', { p_notification: job.id })
          if (noticeError) throw new Error('notice unavailable')
          if (notice?.already_sent) { result = 'sent' }
          else {
            if (!notice || notice.owner_id !== job.user_id) throw new MailPermanent('notice held for review')
            const { data: identity, error: identityError } = await db.auth.admin.getUserById(job.user_id)
            const user = identity?.user
            if (identityError || !user?.email || !user.email_confirmed_at || !eligibleEmail(user.email)) throw new MailPermanent('confirmed eligible recipient required')
            message = { to: user.email, subject: notice.subject, html: notice.html, text: notice.text }
          }
        } else if (job.payload?.notice_recipient_id) {
          if (!sandbox && !budgetEnabled()) throw new MailDeferred(guardHoldUntil(), 'email budget required')
          const { data: valid, error: validationError } = await db.rpc('plan_notice_valid', { p_recipient: job.payload.notice_recipient_id })
          if (validationError || !valid) throw new MailPermanent('notice delivery under review')
          const { data: identity, error: identityError } = await db.auth.admin.getUserById(job.user_id)
          const user = identity?.user
          if (identityError || !user?.email || !user.email_confirmed_at || !eligibleEmail(user.email)) throw new MailPermanent('confirmed eligible recipient required')
          message = planMail(user.email, job.kind, job.payload)
        } else {
          const { data: profile } = await db.from('profiles').select('email').eq('id', job.user_id).maybeSingle()
          const to = profile?.email as string | undefined
          if (!to || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) throw new MailPermanent('no e-mail address')
          message = planMail(to, job.kind, job.payload ?? {})
        }
        if (message) {
          if (!recipientAllowed(message.to)) throw new MailDeferred(guardHoldUntil(), 'recipient guard')
          await (options.transport ?? sendPlanMail)(message, `plan-notification/${job.id}`)
          result = sandbox ? 'test_sent' : 'sent'
        }
      } catch (e) {
        if (e instanceof MailDeferred) { result = 'defer'; until = holdUntil = e.until; error = e.reason }
        else if (e instanceof MailPermanent) { result = 'failed'; error = e.message }
        else { result = 'retry'; error = 'send error' }
      }
    }
    if (result === 'defer') {
      const d = await db.rpc('plan_notification_defer', { p_id: job.id, p_lease: job.lease, p_until: (until ?? guardHoldUntil()).toISOString(), p_reason: error ?? 'deferred' })
      if (d.error || d.data !== true) report.unconfirmed++; else report.deferred++
      continue
    }
    const done = await db.rpc('finish_plan_notification', { p_id: job.id, p_lease: job.lease, p_result: result, p_error: error ?? null, ...(options.now ? { p_now: options.now.toISOString() } : {}) })
    if (done.error || done.data !== true) report.unconfirmed++
    else if (result === 'test_sent') report.testSent++
    else report[result]++
  }
  return report
}

// One cycle of the transition scheduler: reminders (idempotent), the limit after the end date (idempotent), then delivery.
export async function runPlanTransitionCycle(db: SupabaseClient, options: { transport?: PlanTransport; limit?: number } = {}) {
  const phase = (await db.rpc('plan_transition_phase').throwOnError()).data as string
  const reminders = (phase === 'grace' || phase === 'enforced') ? (await db.rpc('plan_notifications_schedule').throwOnError()).data as number : 0
  const applied = (phase === 'grace' || phase === 'enforced') ? await applyAvailablePlanNotices(db) : null
  if (applied && applied.hidden > 0) syncPublicListings() // the limit may have just hidden listings
  // Delivery only where it is allowed: Sandbox with a test transport, or Live with the notification flag on. Otherwise rows simply wait.
  const canSend = process.env.STRIPE_MODE === 'sandbox' ? Boolean(options.transport) : process.env.STRIPE_MODE === 'live' && process.env.PRINTINGBG_PLAN_NOTIFICATIONS === 'true'
  const delivery = canSend ? await drainPlanNotifications(db, options) : null
  return { phase, reminders, applied, delivery }
}