import type { SupabaseClient } from '@supabase/supabase-js'
import { renderLegalMail, sendLegalMail } from '@/lib/email'
import { guardHoldUntil, mailDailyCap, mailTotalCap, MailDeferred, MailPermanent, recipientAllowed } from '@/lib/email-delivery'
import { budgetEnabled } from '@/lib/email-budget'

// Mission 005J Phase 4: one outbox for legal e-mails (withdrawal confirmation, safety decisions, terms/restriction notices, complaint answers).
// Queueing is idempotent by dedupe key. Sending follows the existing worker rules: Live needs PRINTINGBG_ENABLE_LEGAL_EMAIL=true, Sandbox uses a
// recording transport, the recipient allow-list holds mail back, provider quota defers without burning attempts.
export type LegalMailKind = 'withdrawal_buyer' | 'withdrawal_seller' | 'safety_reporter' | 'safety_seller' | 'terms_notice' | 'restriction_notice' | 'complaint_response' | 'connect_closed' | 'order_complaint' | 'seller_verification'

export async function queueLegalMail(admin: SupabaseClient, m: { dedupe: string; kind: LegalMailKind; to?: string | null; subject: string; body: string }) {
  if (!m.to) return null
  const { data } = await admin.rpc('legal_mail_enqueue', { p_dedupe: m.dedupe, p_kind: m.kind, p_to: m.to, p_subject: m.subject, p_body: m.body }).throwOnError()
  return data as string
}

export async function ownerEmail(admin: SupabaseClient, shopId: string) {
  const { data: shop } = await admin.from('shops').select('owner_id').eq('id', shopId).maybeSingle()
  if (!shop) return null
  return (await admin.auth.admin.getUserById(shop.owner_id)).data.user?.email ?? null
}

type Transport = (message: ReturnType<typeof renderLegalMail>, key: string) => Promise<string | void>
type ClaimedMail = { id: string; to_email: string; subject: string; body: string; attempts: number }

// Keep the existing outbox and shared budget. Lease only seller rows, with
// a conditional update so concurrent workers cannot claim the same row.
async function claimSellerMail(admin: SupabaseClient, limit: number): Promise<ClaimedMail[]> {
  const now = new Date(), iso = now.toISOString()
  const day = new Date(now); day.setUTCHours(0, 0, 0, 0)
  const [sent, held, budget] = await Promise.all([
    admin.from('legal_mail_outbox').select('id', { count: 'exact', head: true }).eq('state', 'sent').gte('sent_at', day.toISOString()),
    admin.from('legal_mail_outbox').select('id', { count: 'exact', head: true }).eq('state', 'pending').gt('claimed_until', iso),
    admin.rpc('email_budget_status'),
  ])
  if (sent.error || held.error || budget.error || !budget.data) throw new Error('Mail budget unavailable.')
  const b = budget.data as { daily_used?: number; monthly_used?: number; daily_limit?: number; monthly_limit?: number; external_daily?: number; external_monthly?: number }
  if (![b.daily_used, b.monthly_used, b.daily_limit, b.monthly_limit, b.external_daily, b.external_monthly].every(Number.isFinite)) throw new Error('Mail budget unavailable.')
  const capacity = Math.max(0, Math.min(limit, mailDailyCap() - (sent.count ?? 0) - (held.count ?? 0),
    mailTotalCap() - (b.daily_used ?? 0) - (b.external_daily ?? 0) - (held.count ?? 0),
    (b.monthly_limit ?? 0) - (b.monthly_used ?? 0) - (b.external_monthly ?? 0)))
  if (!capacity) return []
  const candidates = await admin.from('legal_mail_outbox').select('id').eq('kind', 'seller_verification').eq('state', 'pending')
    .or('hold_until.is.null,hold_until.lt.' + iso).or('claimed_until.is.null,claimed_until.lt.' + iso)
    .order('created_at').limit(capacity).throwOnError()
  const rows: ClaimedMail[] = []
  for (const candidate of candidates.data ?? []) {
    const lease = new Date(now.getTime() + 5 * 60_000).toISOString()
    const { data } = await admin.from('legal_mail_outbox').update({ claimed_until: lease }).eq('id', candidate.id)
      .eq('kind', 'seller_verification').eq('state', 'pending')
      .or('hold_until.is.null,hold_until.lt.' + iso).or('claimed_until.is.null,claimed_until.lt.' + iso)
      .select('id,to_email,subject,body,attempts').maybeSingle().throwOnError()
    if (data) rows.push(data as ClaimedMail)
  }
  return rows
}

export async function drainLegalMail(admin: SupabaseClient, options: { testTransport?: Transport; limit?: number; sellerOnly?: boolean } = {}) {
  const sandbox = process.env.STRIPE_MODE === 'sandbox'
  if (sandbox !== Boolean(options.testTransport) || (!sandbox && (process.env.STRIPE_MODE !== 'live' || process.env.PRINTINGBG_ENABLE_LEGAL_EMAIL !== 'true'))) throw new Error('Legal mail worker mode mismatch.')
  // Atomic claim (005k-03): the database counts today's sent mail and the mail other workers hold, and leases the rows, so concurrent workers share ONE daily budget and never send the same row.
  if (options.sellerOnly && !sandbox && !budgetEnabled()) throw new Error('Shared email budget must be enabled.')
  const data = options.sellerOnly ? await claimSellerMail(admin, options.limit ?? 10)
    : (await admin.rpc('legal_mail_claim', { p_limit: options.limit ?? 10, p_cap: mailDailyCap(), p_total_cap: mailTotalCap() }).throwOnError()).data
  if (!(data ?? []).length) return { sent: 0, testSent: 0, retry: 0, failed: 0, deferred: 0, claimed: 0 }
  const report = { sent: 0, testSent: 0, retry: 0, failed: 0, deferred: 0 }
  let holdUntil: Date | null = null
  for (const row of data ?? []) {
    const set = (patch: object) => admin.from('legal_mail_outbox').update({ ...patch, claimed_until: null }).eq('id', row.id).eq('state', 'pending')
    if (holdUntil) { await set({ hold_until: holdUntil.toISOString() }); report.deferred++; continue }
    if (!recipientAllowed(row.to_email)) { await set({ hold_until: guardHoldUntil().toISOString() }); report.deferred++; continue }
    try {
      const providerId = await (options.testTransport ?? sendLegalMail)(renderLegalMail({ to: row.to_email, subject: row.subject, body: row.body }), 'legal-mail/' + row.id)
      await set({ state: 'sent', sent_at: new Date().toISOString(), attempts: row.attempts + 1 })
      // D58: link the provider message id so webhook events (delivered, bounced, ...) find this row; events that arrived first are applied now. A failure here never undoes the send.
      if (providerId) await admin.rpc('legal_mail_set_provider_id', { p_id: row.id, p_msg: providerId }).then(() => {}, () => {})
      if (sandbox) report.testSent++; else report.sent++
    } catch (e) {
      if (e instanceof MailDeferred) { holdUntil = e.until; await set({ hold_until: e.until.toISOString() }); report.deferred++ }
      else if (e instanceof MailPermanent || row.attempts + 1 >= 5) { await set({ state: 'failed', attempts: row.attempts + 1 }); report.failed++ }
      else { await set({ attempts: row.attempts + 1, hold_until: new Date(Date.now() + 15 * 60_000).toISOString() }); report.retry++ }
    }
  }
  return report
}

/** Bulgarian message texts. Neutral by design: they confirm RECEIPT and state facts, they do not decide a legal right. */
export const mailText = {
  withdrawalBuyer: (order: string) => ({ subject: 'Получихме заявката ти за отказ от поръчка', body: `Получихме заявката ти за отказ от поръчка ${order}. Това е потвърждение за получаването ѝ; производителят ще се свърже с теб. Заявката не е решение по правото на отказ.` }),
  withdrawalBuyerRejected: (order: string, why: string) => ({ subject: 'Заявка за отказ от поръчка', body: `Заявката за отказ от поръчка ${order} е записана, но не може да бъде обработена като отказ: ${why}. Ако смяташ, че е грешка, свържи се с производителя или с нас.` }),
  withdrawalSeller: (order: string) => ({ subject: 'Заявка за отказ от поръчка', body: `Купувач заяви отказ от поръчка ${order}. Прегледай я в Таблото → Жалби и заявки и потвърди получаването.` }),
  safetyReporter: () => ({ subject: 'Получихме сигнала ти', body: 'Получихме сигнала ти за обява. Ще го прегледаме и ще те уведомим за решението.' }),
  safetyDecision: (status: string, decision: string) => ({ subject: 'Решение по твоя сигнал', body: `Сигналът ти е ${status === 'actioned' ? 'уважен' : 'отхвърлен'}. Мотиви: ${decision}` }),
  safetySeller: (title: string, decision: string) => ({ subject: 'Мерки по твоя обява', body: `По сигнал за обява „${title}“ е взето решение за мярка. Мотиви: ${decision}. Можеш да подадеш жалба от Таблото → Жалби и заявки.` }),
  terms: (title: string, effective: string, url: string) => ({ subject: `Промяна в условията: ${title}`, body: `Публикувана е нова версия на „${title}“. Влиза в сила на ${effective}. Прочети я: ${url}` }),
  restriction: (reason: string, effective: string) => ({ subject: 'Ограничение на профила ти', body: `Ограничение влиза в сила на ${effective}. Мотиви: ${reason}. Можеш да подадеш жалба от Таблото → Жалби и заявки.` }),
  connectClosed: () => ({ subject: 'Връзката със Stripe е прекратена', body: 'По твоя заявка за изтриване връзката на магазина ти със Stripe е прекратена и картовите плащания през платформата са спрени. Самият Stripe акаунт е твой и остава у теб: ако искаш да го затвориш, направи го от своето Stripe табло. Не сме местили и не местим пари.' }),
  complaint: (response: string) => ({ subject: 'Отговор по твоята жалба', body: `Отговор: ${response}` }),
}
