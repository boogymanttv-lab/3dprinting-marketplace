import type { SupabaseClient } from '@supabase/supabase-js'
import { sendWithBudget, type DirectPayload } from '@/lib/email-budget'
import { MailDeferred, MailPermanent, recipientAllowed, guardHoldUntil } from '@/lib/email-delivery'
import { sendQueuedMail } from '@/lib/email'
import { unsubscribeUrl } from '@/lib/foundation/privacy'
import { escapeCampaignText, renderCampaignBody } from '@/lib/marketing-content'

type Claim = { id: string; user_id: string; lease_token: string; first_attempt_at: string | null; subject: string; body: string }

export async function drainMarketing(admin: SupabaseClient, transport = sendQueuedMail) {
  const report = { sent: 0, pending: 0, failed: 0, skipped: 0, uncertain: 0 }
  const { data } = await admin.rpc('marketing_campaign_claim', { p_limit: 10 }).throwOnError()
  const origin = process.env.NEXT_PUBLIC_APP_URL ?? 'https://www.3dprintingbg.com'
  for (const row of (data ?? []) as Claim[]) {
    const finish = async (state: keyof typeof report, provider: string | null = null, next: Date | null = null, attempt = false) => {
      const { data: ok } = await admin.rpc('marketing_campaign_finish', {
        p_id: row.id, p_token: row.lease_token, p_state: state, p_provider: provider,
        p_next: next?.toISOString() ?? null, p_attempt: attempt,
      }).throwOnError()
      if (ok) report[state]++
    }
    // Resend's idempotency window is 24 hours. Never blindly retry an ambiguous old send.
    if (row.first_attempt_at && Date.now() - Date.parse(row.first_attempt_at) > 20 * 3600_000) {
      await finish('uncertain'); continue
    }
    try {
      const { data: address } = await admin.rpc('marketing_campaign_address', { p_id: row.id, p_token: row.lease_token }).throwOnError()
      if (!address) { await finish(row.first_attempt_at ? 'uncertain' : 'skipped'); continue }
      if (!recipientAllowed(address)) { await finish('pending', null, guardHoldUntil()); continue }
      const url = unsubscribeUrl(origin, row.user_id)
      if (!url || !url.startsWith('https://')) { await finish('pending', null, guardHoldUntil()); continue }
      const html = '<div style="font-family:sans-serif;max-width:520px;margin:auto;padding:24px">' +
        '<h2>' + escapeCampaignText(row.subject) + '</h2>' +
        renderCampaignBody(row.body, process.env.NEXT_PUBLIC_SUPABASE_URL) +
        '<p><a href="' + escapeCampaignText(url) + '">Отпиши се от маркетингови съобщения</a></p></div>'
      const payload: DirectPayload = { from: (process.env.NEXT_PUBLIC_APP_NAME ?? '3DPrintingBG') + ' <noreply@3dprintingbg.com>',
        to: address, subject: row.subject, html,
        headers: { 'List-Unsubscribe': '<' + url + '>', 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } }
      const key = 'marketing/' + row.id
      // Record the start before calling the provider, so crashes cannot extend the safe retry window.
      const id = await sendWithBudget({ source: 'marketing', priority: 'bulk', key, db: admin }, async () => {
        const { data: started } = await admin.rpc('marketing_campaign_start', { p_id: row.id, p_token: row.lease_token }).throwOnError()
        if (!started) throw new Error('Lease expired')
        return transport(payload, key)
      }, x => x)
      if (!id) throw new Error('Unconfirmed provider response')
      await finish('sent', id)
    } catch (error) {
      if (error instanceof MailDeferred) await finish('pending', null, error.until)
      else if (error instanceof MailPermanent) await finish('failed', null, null, true)
      else await finish('pending', null, new Date(Date.now() + 15 * 60_000), true)
    }
  }
  return report
}
