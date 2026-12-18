import type { SupabaseClient } from '@supabase/supabase-js'
import { MailDeferred, MailPermanent, classifySendError } from '@/lib/email-delivery'

// D58: ONE e-mail budget for every sender that uses the Resend account (legal mail, invoices, paid-order mails, plan notices, direct order/status/plan/flag mails, broadcast).
// The database reserves a unit atomically (advisory lock: concurrent requests cannot oversell the day or the month), the sender commits it after the provider accepted the mail
// or releases it when sending failed. Priorities keep room for critical mail: bulk may use 50% of the limit, normal 75%, high 90%, critical 100% (minus the share reserved for
// senders the app cannot see, see email_budget_settings.external_*). Enforcement is OFF unless PRINTINGBG_EMAIL_BUDGET=on, so the code can be deployed before the migration;
// with the flag ON the budget FAILS CLOSED. Accounting is conservative: a reservation that was never confirmed (crash after the provider accepted the mail) stays counted for 24 h, a retry with the
// same idempotency key reuses it (no double count, and the provider de-duplicates the mail itself), and email_budget_reconcile closes it afterwards.
export type EmailPriority = 'critical' | 'high' | 'normal' | 'bulk'
export const budgetEnabled = (env: NodeJS.ProcessEnv = process.env) => env.PRINTINGBG_EMAIL_BUDGET === 'on'

type Reservation = { id: string | null; ok: boolean; reason: string | null; retry_at: string | null }
const adminClient = async (): Promise<SupabaseClient> => (await import('@/lib/supabase/admin')).createAdminClient()

/** Runs `send` inside a reservation. Quota exhausted -> MailDeferred (callers keep the mail and retry at `until`). A budget outage never blocks a mail: it fails open (the provider's own 429 is still classified). */
export async function sendWithBudget<T>(opts: { source: string; priority: EmailPriority; units?: number; key?: string; db?: SupabaseClient; force?: boolean }, send: () => Promise<T>, providerId: (result: T) => string | null = () => null): Promise<T> {
  if (!budgetEnabled() && !opts.force) return send()
  let db: SupabaseClient, res: Reservation | null = null
  try {
    db = opts.db ?? await adminClient()
    const { data, error } = await db.rpc('email_budget_reserve', { p_source: opts.source, p_priority: opts.priority, p_units: opts.units ?? 1, p_key: opts.key ?? null })
    if (error) throw new Error('rpc')
    res = (Array.isArray(data) ? data[0] : data) as Reservation
  } catch {
    // Flag ON + budget system unavailable: NEVER send uncontrolled. The caller keeps the mail and retries (workers: back-off; important direct mails: durable queue).
    console.error('[email-budget] unavailable, mail held for retry')
    throw new MailDeferred(new Date(Date.now() + 5 * 60_000), 'email budget unavailable')
  }
  if (!res.ok) throw new MailDeferred(res.retry_at ? new Date(res.retry_at) : new Date(Date.now() + 30 * 60_000), res.reason ?? 'email budget')
  try {
    const result = await send()
    await db.rpc('email_budget_commit', { p_id: res.id, p_provider: providerId(result) }).then(() => {}, () => {})
    return result
  } catch (e) {
    await db.rpc('email_budget_release', { p_id: res.id }).then(() => {}, () => {})
    throw e
  }
}

export type DirectPayload = { from: string; to: string; subject: string; html: string; headers?: Record<string, string> }
export async function enqueueDirect(source: string, priority: 'critical' | 'high', payload: DirectPayload, next?: Date, db?: SupabaseClient) {
  const c = db ?? await adminClient()
  await c.rpc('email_direct_enqueue', { p_source: source, p_priority: priority, p_payload: payload, p_next: next?.toISOString() ?? null }).throwOnError()
}

export type DirectTransport = (payload: DirectPayload, key: string) => Promise<string | null>
/** Sends what is due from the durable queue: quota -> deferred without using an attempt; transient errors back off (5, 10, 20 ... min, 6 attempts); the Resend idempotency key makes a lost answer safe. */
export async function drainDirectQueue(admin: SupabaseClient, transport: DirectTransport, options: { limit?: number; serviceOnly?: boolean } = {}) {
  const report = { claimed: 0, sent: 0, deferred: 0, retry: 0, failed: 0 }
  const { data } = await admin.rpc(options.serviceOnly ? 'growth_service_claim' : 'email_direct_claim', { p_limit: options.limit ?? 10 }).throwOnError()
  let hold: Date | null = null
  for (const row of (data ?? []) as { id: string; source: string; priority: 'critical' | 'high'; payload: DirectPayload }[]) {
    report.claimed++
    const finish = (result: string, provider?: string | null, next?: Date | null) => admin.rpc('email_direct_finish', { p_id: row.id, p_result: result, p_provider: provider ?? null, p_next: next?.toISOString() ?? null })
    if (hold) { await finish('deferred', null, hold); report.deferred++; continue }
    try {
      const id = await sendWithBudget({ source: row.source, priority: row.priority, key: 'direct-queue/' + row.id, db: admin, force: options.serviceOnly === true }, () => transport(row.payload, 'direct-queue/' + row.id), r => r)
      await finish('sent', id); report.sent++
    } catch (e) {
      const err = e instanceof Error && !(e instanceof MailDeferred) && !(e instanceof MailPermanent) ? classifySendError(e as { statusCode?: number; name?: string }) : e
      if (err instanceof MailDeferred) { hold = err.until; await finish('deferred', null, err.until); report.deferred++ }
      else if (err instanceof MailPermanent) { await finish('failed'); report.failed++ }
      else { await finish('retry'); report.retry++ }
    }
  }
  return report
}
