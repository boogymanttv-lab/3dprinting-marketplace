import type { SupabaseClient } from '@supabase/supabase-js'
import { renderInvoiceEmail, sendInvoiceEmail } from '@/lib/email'
import { guardHoldUntil, MailDeferred, MailPermanent, recipientAllowed } from '@/lib/email-delivery'
import { ledgerEnabled } from './ledger'
import { eur, previousMonth, recipientSnapshot } from './invoice-format'

// Mission 005J Phase 3 (T3/T4/U7). Runs only when the legal_rules row `commission_invoicing` is on AND billing_settings.issuer names a
// confirmed issuer and an ENABLED tax regime ({"name":..., "tax_regime":"<code>", ...}). With anything missing it does nothing and says why.
// It never charges, refunds or moves money: documents are accounting records of what the ledger already holds.

type Report = { skipped?: string; drafts: number; issued: number; held: number; queued: number; failed: number }

export async function runInvoicing(admin: SupabaseClient, now = new Date()): Promise<Report> {
  const report: Report = { drafts: 0, issued: 0, held: 0, queued: 0, failed: 0 }
  if (!(await ledgerEnabled(admin, 'commission_invoicing'))) return { ...report, skipped: 'switch_off' }
  const { data: issuer } = await admin.from('billing_settings').select('value').eq('key', 'issuer').maybeSingle().throwOnError()
  const regime = issuer?.value?.tax_regime as string | undefined
  if (!issuer?.value?.name || !regime) return { ...report, skipped: 'issuer_not_configured' }
  const { data: reg } = await admin.from('tax_regimes').select('enabled').eq('code', regime).maybeSingle().throwOnError()
  if (!reg?.enabled) return { ...report, skipped: 'regime_not_enabled' }

  const { start, end } = previousMonth(now)
  const { data: open } = await admin.from('commission_entries').select('shop_id').is('document_id', null).lt('created_at', new Date(Date.parse(end) + 86400000).toISOString()).throwOnError()
  const { data: subs } = await admin.from('billing_documents').select('id,shop_id').eq('status', 'draft').not('source_ref', 'is', null).throwOnError()
  const drafts = new Set<string>((subs ?? []).map(d => d.id))
  for (const shop of new Set((open ?? []).map(r => r.shop_id as string))) {
    try {
      const { data } = await admin.rpc('billing_commission_draft', { p_shop: shop, p_start: start, p_end: end }).throwOnError()
      for (const id of (data as string[]) ?? []) drafts.add(id)
    } catch { report.failed++ }
  }
  report.drafts = drafts.size
  for (const id of drafts) {
    try {
      const { data: doc } = await admin.from('billing_documents').select('id,shop_id,status').eq('id', id).single().throwOnError()
      if (doc.status !== 'draft') continue
      const [{ data: shop }, { data: priv }] = await Promise.all([
        admin.from('shops').select('name,company_name,eik,vat_number,company_address,owner_id').eq('id', doc.shop_id).single().throwOnError(),
        admin.from('shop_private').select('legal_name,legal_address,tin,contact_email').eq('shop_id', doc.shop_id).maybeSingle().throwOnError()])
      const owner = await admin.auth.admin.getUserById(shop.owner_id)
      const recipient = recipientSnapshot(shop, priv, owner.data.user?.email)
      if (!recipient) { report.held++; continue }          // no legal name declared: stays a draft, never issued to an unnamed recipient
      await admin.rpc('billing_issue_document', { p_document: id, p_regime: regime, p_recipient: recipient }).throwOnError()
      report.issued++
      if (recipient.email) {
        await admin.from('billing_document_emails').upsert({ document_id: id, to_email: recipient.email }, { onConflict: 'document_id', ignoreDuplicates: true }).throwOnError()
        report.queued++
      }
    } catch { report.failed++ }
  }
  return report
}

type Transport = (message: ReturnType<typeof renderInvoiceEmail>, key: string) => Promise<void>
/** Sends queued document e-mails. Live needs PRINTINGBG_ENABLE_INVOICE_EMAIL=true; Sandbox needs the recording transport; mismatch throws. */
export async function drainInvoiceEmails(admin: SupabaseClient, options: { testTransport?: Transport; limit?: number } = {}) {
  const sandbox = process.env.STRIPE_MODE === 'sandbox'
  if (sandbox !== Boolean(options.testTransport) || (!sandbox && (process.env.STRIPE_MODE !== 'live' || process.env.PRINTINGBG_ENABLE_INVOICE_EMAIL !== 'true'))) throw new Error('Invoice email worker mode mismatch.')
  const now = new Date()
  const { data } = await admin.from('billing_document_emails').select('document_id,to_email,attempts').eq('state', 'pending')
    .or(`hold_until.is.null,hold_until.lt.${now.toISOString()}`).order('created_at').limit(options.limit ?? 10).throwOnError()
  const report = { sent: 0, testSent: 0, retry: 0, failed: 0, deferred: 0 }
  let holdUntil: Date | null = null
  for (const row of data ?? []) {
    const set = (patch: object) => admin.from('billing_document_emails').update(patch).eq('document_id', row.document_id).eq('state', 'pending')
    if (holdUntil) { await set({ hold_until: holdUntil.toISOString() }); report.deferred++; continue }
    if (!recipientAllowed(row.to_email)) { await set({ hold_until: guardHoldUntil().toISOString() }); report.deferred++; continue }
    try {
      const { data: d } = await admin.from('billing_documents').select('doc_type,number,net_cents,vat_cents,gross_cents,shop_id,status').eq('id', row.document_id).single().throwOnError()
      if (d.status !== 'issued' || !d.number) { await set({ state: 'failed' }); report.failed++; continue }
      const { data: shop } = await admin.from('shops').select('name').eq('id', d.shop_id).single().throwOnError()
      const message = renderInvoiceEmail({ to: row.to_email, docType: d.doc_type, number: d.number, shopName: shop.name, net: eur(d.net_cents), vat: eur(d.vat_cents), gross: eur(d.gross_cents) })
      await (options.testTransport ?? sendInvoiceEmail)(message, 'billing-document/' + row.document_id)
      await set({ state: 'sent', sent_at: new Date().toISOString(), attempts: row.attempts + 1 })
      if (sandbox) report.testSent++; else report.sent++
    } catch (e) {
      if (e instanceof MailDeferred) { holdUntil = e.until; await set({ hold_until: e.until.toISOString() }); report.deferred++ }
      else if (e instanceof MailPermanent || row.attempts + 1 >= 5) { await set({ state: 'failed', attempts: row.attempts + 1 }); report.failed++ }
      else { await set({ attempts: row.attempts + 1, hold_until: new Date(Date.now() + 15 * 60_000).toISOString() }); report.retry++ }
    }
  }
  return report
}
