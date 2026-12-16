import type { SupabaseClient } from '@supabase/supabase-js'
import { renderPaidOrderEmail, sendPaidOrderEmail } from '@/lib/email'
import { guardHoldUntil, MailDeferred, MailPermanent, recipientAllowed } from '@/lib/email-delivery'

type Job = { order_id: string; audience: 'buyer' | 'seller'; lease: string; payload: Parameters<typeof renderPaidOrderEmail>[1] }
type Transport = (message: ReturnType<typeof renderPaidOrderEmail>, key: string) => Promise<void>

export async function drainPaidEmails(db: SupabaseClient, options: { testTransport?: Transport; limit?: number } = {}) {
  const sandbox = process.env.STRIPE_MODE === 'sandbox'
  if (sandbox !== Boolean(options.testTransport) ||
      (!sandbox && (process.env.STRIPE_MODE !== 'live' || process.env.PRINTINGBG_ENABLE_PAID_EMAIL !== 'true'))) {
    throw new Error('Email worker mode mismatch.')
  }
  const { data } = await db.rpc('claim_order_emails',{p_limit:options.limit ?? 10}).throwOnError()
  const report = { sent:0, testSent:0, retry:0, failed:0, unconfirmed:0, deferred:0 }
  let holdUntil: Date | null = null // the provider refused for a while: the rest of this batch is handed back unsent
  for (const job of (data ?? []) as Job[]) {
    let outcome: 'sent' | 'test_sent' | 'retry' | 'failed' | 'defer'
    let until: Date | null = holdUntil
    if (until) outcome = 'defer'
    else if (!job.payload.to || job.payload.orderId !== job.order_id) outcome = 'failed'
    else if (!recipientAllowed(job.payload.to)) { outcome = 'defer'; until = guardHoldUntil() }
    else {
      try {
        const message = renderPaidOrderEmail(job.audience,job.payload)
        const key = 'paid-order/' + job.order_id + '/' + job.audience
        await (options.testTransport ?? sendPaidOrderEmail)(message,key)
        outcome = sandbox ? 'test_sent' : 'sent'
      } catch (e) {
        if (e instanceof MailDeferred) { outcome = 'defer'; until = holdUntil = e.until }
        else outcome = e instanceof MailPermanent ? 'failed' : 'retry'
      }
    }
    if (outcome === 'defer') {
      const d = await db.rpc('order_email_defer',{p_order:job.order_id,p_audience:job.audience,p_lease:job.lease,p_until:(until ?? guardHoldUntil()).toISOString()})
      if (d.error || d.data !== true) report.unconfirmed++; else report.deferred++
      continue
    }
    const result = await db.rpc('finish_order_email',{
      p_order:job.order_id,p_audience:job.audience,p_lease:job.lease,p_result:outcome,
    })
    if (result.error || result.data !== true) report.unconfirmed++
    else if (outcome === 'test_sent') report.testSent++
    else report[outcome]++
  }
  return report
}
