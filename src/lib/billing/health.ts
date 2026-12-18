import type { SupabaseClient } from '@supabase/supabase-js'

// Mission 005I-C: read-only financial health. The database returns aggregate counts and ages only (billing_health_summary); this module turns them
// into healthy / warning / critical (or unavailable when the summary cannot be read). No address, name, amount or Stripe payload is ever part of it,
// and nothing here changes a record: the only remedies are the existing idempotent workers.

export type HealthLevel = 'healthy' | 'warning' | 'critical' | 'unavailable'
export type HealthIssue = { level: 'warning' | 'critical'; code: string; detail: string }
export type HealthReport = { status: HealthLevel; issues: HealthIssue[]; counts: Record<string, number | null> }

type Num = number | null | undefined
type CronRow = { last_started_age_s?: Num; last_success_age_s?: Num; last_failure_age_s?: Num; consecutive_failures?: Num; runs?: Num }
export type HealthSummary = {
  plan_notifications?: { pending?: Num; oldest_pending_seconds?: Num; failed_final?: Num; failed_final_24h?: Num; stuck_sending?: Num }
  order_emails?: { pending?: Num; oldest_pending_seconds?: Num; failed?: Num; failed_24h?: Num; stuck_leases?: Num }
  subscriptions?: { total?: Num; reconcile_due?: Num; oldest_due_seconds?: Num; reconcile_failing?: Num; max_failures?: Num; stuck_leases?: Num; stale?: Num; inconsistent?: Num }
  checkouts?: { pending_without_subscription?: Num; recovery_exhausted?: Num; paid_orders_without_order?: Num }
  cron?: Record<string, CronRow>
  legal_mail?: { other_sent_today?: Num; pending?: Num; oldest_pending_seconds?: Num; failed_24h?: Num; stuck_claims?: Num; sent_today?: Num }
  complaints?: { escalated_waiting?: Num; escalated_over_72h?: Num; unnotified_events?: Num }
  delivery?: { bounced_24h?: Num; delayed_over_1h?: Num; conflicts?: Num; orphan_events?: Num; sent_without_events?: Num }
  budget?: { stale_reserved?: Num; daily_used?: Num; daily_limit?: Num; monthly_used?: Num; monthly_limit?: Num }
  direct_queue?: { pending?: Num; failed_24h?: Num; oldest_pending_seconds?: Num }
  verification?: { notice_conflicts?: Num; notice_failed?: Num; open?: Num; overdue?: Num; review_waiting_over_7d?: Num; unnotified_events?: Num }
}

import { serviceMailReady } from '@/lib/service-mail-ready'

// Which scheduled tasks are expected to run, and how often (seconds), from the same flags the routes use.
export function expectedTasks(env: NodeJS.ProcessEnv) {
  const tasks: Record<string, number> = {}
  if (env.STRIPE_MODE === 'live' && env.PRINTINGBG_ENABLE_PAID_EMAIL === 'true') tasks['paid-email'] = 300
  if (env.PRINTINGBG_BILLING_LIFECYCLE === 'true') { tasks.reconcile = 900; tasks.limits = 900; if (env.PRINTINGBG_PLAN_NOTIFICATIONS === 'true') tasks.notify = 900 }
  if (env.PRINTINGBG_LEGAL_MAIL === 'true') tasks['legal-mail'] = 900
  if (env.PRINTINGBG_EMAIL_BUDGET === 'on' || serviceMailReady(env)) tasks['email-queue'] = 900
  if (env.PRINTINGBG_ADS === 'on') tasks['ads'] = 3600
  if (env.PRINTINGBG_MANUFACTURING === 'on') tasks['manufacturing'] = 3600
  if (env.PRINTINGBG_ORDER_COMPLAINTS === 'true') tasks['order-complaints'] = 1800
  if (env.PRINTINGBG_SELLER_VERIFICATION === 'true') tasks['seller-verification'] = 86400
  return tasks
}

const n = (v: Num) => (typeof v === 'number' && Number.isFinite(v) ? v : Number(v ?? 0) || 0)

export function evaluateHealth(summary: HealthSummary | null, env: NodeJS.ProcessEnv = process.env): HealthReport {
  if (!summary) return { status: 'unavailable', issues: [], counts: {} }
  const issues: HealthIssue[] = []
  const add = (level: 'warning' | 'critical', code: string, detail: string) => issues.push({ level, code, detail })
  const pn = summary.plan_notifications ?? {}, oe = summary.order_emails ?? {}, sb = summary.subscriptions ?? {}, ck = summary.checkouts ?? {}

  if (n(pn.failed_final_24h) > 0) add(n(pn.failed_final_24h) >= 5 ? 'critical' : 'warning', 'plan_email_failed', `${n(pn.failed_final_24h)} notification(s) failed for good in 24 h`)
  if (n(oe.failed_24h) > 0) add(n(oe.failed_24h) >= 3 ? 'critical' : 'warning', 'order_email_failed', `${n(oe.failed_24h)} paid-order e-mail(s) failed for good in 24 h`)
  for (const [name, age] of [['plan', pn.oldest_pending_seconds], ['order', oe.oldest_pending_seconds]] as const) {
    if (n(age) > 7200) add('critical', `${name}_email_backlog`, `oldest waiting ${Math.round(n(age) / 60)} min`)
    else if (n(age) > 1800) add('warning', `${name}_email_backlog`, `oldest waiting ${Math.round(n(age) / 60)} min`)
  }
  if (n(pn.stuck_sending) > 0) add('critical', 'plan_email_stuck', `${n(pn.stuck_sending)} stuck in sending`)
  if (n(oe.stuck_leases) > 0) add('critical', 'order_email_stuck', `${n(oe.stuck_leases)} with an expired lease`)

  if (n(sb.oldest_due_seconds) > 7200) add('critical', 'reconcile_backlog', `oldest due ${Math.round(n(sb.oldest_due_seconds) / 60)} min ago`)
  else if (n(sb.oldest_due_seconds) > 2700) add('warning', 'reconcile_backlog', `oldest due ${Math.round(n(sb.oldest_due_seconds) / 60)} min ago`)
  if (n(sb.max_failures) >= 5) add('critical', 'reconcile_failing', `${n(sb.reconcile_failing)} subscription(s) failing, up to ${n(sb.max_failures)} times`)
  else if (n(sb.reconcile_failing) > 0) add('warning', 'reconcile_failing', `${n(sb.reconcile_failing)} subscription(s) failed their last check`)
  if (n(sb.stuck_leases) > 0) add('critical', 'reconcile_stuck', `${n(sb.stuck_leases)} stuck lease(s)`)
  if (n(sb.stale) > 0) add('warning', 'subscription_stale', `${n(sb.stale)} past their term without an update`)
  if (n(sb.inconsistent) > 0) add('critical', 'subscription_inconsistent', `${n(sb.inconsistent)} inconsistent state(s)`)
  if (n(ck.recovery_exhausted) > 0) add('critical', 'checkout_unrecovered', `${n(ck.recovery_exhausted)} checkout(s) not recovered after 12 tries`)
  else if (n(ck.pending_without_subscription) > 0) add('warning', 'checkout_pending', `${n(ck.pending_without_subscription)} checkout(s) older than 1 h without a subscription`)
  if (n(ck.paid_orders_without_order) > 0) add('warning', 'paid_order_missing', `${n(ck.paid_orders_without_order)} paid card checkout(s) without an order`)

  const lm = summary.legal_mail ?? {}, cp = summary.complaints ?? {}, vf = summary.verification ?? {}
  if (n(lm.failed_24h) > 0) add(n(lm.failed_24h) >= 3 ? 'critical' : 'warning', 'legal_mail_failed', `${n(lm.failed_24h)} legal e-mail(s) failed for good in 24 h`)
  if (n(lm.oldest_pending_seconds) > 7200) add('critical', 'legal_mail_backlog', `oldest waiting ${Math.round(n(lm.oldest_pending_seconds) / 60)} min`)
  else if (n(lm.oldest_pending_seconds) > 1800) add('warning', 'legal_mail_backlog', `oldest waiting ${Math.round(n(lm.oldest_pending_seconds) / 60)} min`)
  if (n(lm.sent_today) + n(lm.other_sent_today) >= 90) add('warning', 'mail_quota_near', `${n(lm.sent_today) + n(lm.other_sent_today)} counted mails today of the 100/day provider quota`)
  if (n(lm.stuck_claims) > 0) add('warning', 'legal_mail_stuck', `${n(lm.stuck_claims)} claimed but not finished`)
  const dl = summary.delivery ?? {}, bg = summary.budget ?? {}, dq = summary.direct_queue ?? {}
  if (n(dl.bounced_24h) > 0) add('warning', 'email_bounced', `${n(dl.bounced_24h)} e-mail(s) bounced or failed at the provider in 24 h`)
  if (n(dl.delayed_over_1h) > 0) add('warning', 'email_delayed', `${n(dl.delayed_over_1h)} e-mail(s) delayed by the provider for over 1 h`)
  if (n(dl.conflicts) > 0) add('warning', 'email_event_conflict', `${n(dl.conflicts)} e-mail(s) with contradictory delivery events (history kept; review)`)
  if (n(dl.orphan_events) > 0) add('warning', 'email_orphan_events', `${n(dl.orphan_events)} provider event(s) for unknown messages older than 1 h`)
  if (n(dl.sent_without_events) > 0) add('warning', 'email_no_delivery_events', `${n(dl.sent_without_events)} sent e-mail(s) without any delivery event after 2 h (is the webhook configured?)`)
  if (n(bg.daily_limit) > 0 && n(bg.daily_used) >= 0.9 * n(bg.daily_limit)) add('warning', 'email_budget_daily_near', `${n(bg.daily_used)} of ${n(bg.daily_limit)} daily e-mails reserved or sent`)
  if (n(bg.monthly_limit) > 0 && n(bg.monthly_used) >= 0.9 * n(bg.monthly_limit)) add('warning', 'email_budget_monthly_near', `${n(bg.monthly_used)} of ${n(bg.monthly_limit)} monthly e-mails reserved or sent`)
  if (n(bg.stale_reserved) > 0) add('warning', 'email_budget_stale', `${n(bg.stale_reserved)} e-mail reservation(s) never confirmed (counted conservatively for 24 h)`)
  if (n(dq.failed_24h) > 0) add('critical', 'email_queue_failed', `${n(dq.failed_24h)} queued order/status mail(s) failed for good in 24 h`)
  if (n(dq.oldest_pending_seconds) > 21600) add('warning', 'email_queue_backlog', `oldest queued mail waits ${Math.round(n(dq.oldest_pending_seconds) / 3600)} h`)
  if (n(cp.unnotified_events) > 0) add('warning', 'complaint_notices_pending', `${n(cp.unnotified_events)} complaint event(s) without a queued notice`)
  if (n(cp.escalated_over_72h) > 0) add('warning', 'complaint_escalated_waiting', `${n(cp.escalated_over_72h)} escalated complaint(s) waiting more than 72 h for an administrator`)
  if (n(vf.unnotified_events) > 0) add('warning', 'verification_notices_pending', `${n(vf.unnotified_events)} verification event(s) without a queued notice`)
  if (n(vf.notice_conflicts) > 0) add('warning', 'verification_notice_conflict', `${n(vf.notice_conflicts)} case(s) with a bounced/contradictory notice after the clock started; administrator review needed (no overdue is set)`)
  if (n(vf.notice_failed) > 0) add('warning', 'verification_notice_failed', `${n(vf.notice_failed)} verification notice(s) not delivered; the 30-day clock has not started`)
  if (n(vf.review_waiting_over_7d) > 0) add('warning', 'verification_review_waiting', `${n(vf.review_waiting_over_7d)} case(s) waiting more than 7 days for review`)

  const cron = summary.cron ?? {}
  for (const [task, every] of Object.entries(expectedTasks(env))) {
    const row = cron[task]
    if (!row || !n(row.runs)) { add('warning', `cron_${task}_never`, 'enabled but has not run yet'); continue }
    const age = row.last_success_age_s == null ? Infinity : n(row.last_success_age_s)
    if (n(row.consecutive_failures) >= 3) add('critical', `cron_${task}_failing`, `${n(row.consecutive_failures)} failures in a row`)
    else if (n(row.consecutive_failures) > 0) add('warning', `cron_${task}_failing`, `${n(row.consecutive_failures)} failure(s) in a row`)
    if (age > every * 12) add('critical', `cron_${task}_silent`, `no success for ${Number.isFinite(age) ? Math.round(age / 60) + ' min' : 'ever'}`)
    else if (age > every * 3) add('warning', `cron_${task}_silent`, `no success for ${Math.round(age / 60)} min`)
  }
  const hook = cron.webhook
  if (hook && n(hook.consecutive_failures) >= 3) add('critical', 'webhook_failing', `${n(hook.consecutive_failures)} webhook deliveries failed in a row`)
  else if (hook && n(hook.consecutive_failures) > 0) add('warning', 'webhook_failing', `${n(hook.consecutive_failures)} webhook delivery failure(s) in a row`)
  const status: HealthLevel = issues.some(i => i.level === 'critical') ? 'critical' : issues.length ? 'warning' : 'healthy'
  const counts: Record<string, number | null> = {
    plan_pending: n(pn.pending), plan_failed_24h: n(pn.failed_final_24h), order_pending: n(oe.pending), order_failed_24h: n(oe.failed_24h),
    subscriptions: n(sb.total), reconcile_due: n(sb.reconcile_due), stale: n(sb.stale), inconsistent: n(sb.inconsistent),
    checkout_pending: n(ck.pending_without_subscription),
    legal_mail_pending: n(lm.pending), legal_mail_sent_today: n(lm.sent_today), complaints_escalated: n(cp.escalated_waiting), verification_open: n(vf.open), verification_overdue: n(vf.overdue),
  }
  return { status, issues, counts }
}

export async function financialHealth(admin: SupabaseClient, env: NodeJS.ProcessEnv = process.env): Promise<HealthReport> {
  const { data, error } = await admin.rpc('billing_health_summary')
  if (error || !data) return evaluateHealth(null, env)
  // 005k-03 counters (legal mail, complaints, verification). A missing function (migration not applied yet) must not make the whole report unavailable.
  const extra = await admin.rpc('legal_health_summary')
  return evaluateHealth({ ...(data as HealthSummary), ...(extra.error || !extra.data ? {} : (extra.data as HealthSummary)) }, env)
}
