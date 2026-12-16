import type { SupabaseClient } from '@supabase/supabase-js'

// Mission 005J Phase 3: webhook -> commission ledger (005j-03). OFF unless the legal_rules row `commission_ledger` is enabled; a failed read also means OFF.
// The caller has already verified the event against Stripe. Every call is idempotent by Stripe event id (database side), so Stripe's retry of a
// failed delivery is safe; an error here is deliberately NOT swallowed: the webhook answers 5xx and Stripe redelivers.
// Nothing here moves money: the ledger only records what Stripe reports (commission refunded by Stripe) and what is owed (credit notes).

export async function ledgerEnabled(admin: SupabaseClient, key: 'commission_ledger' | 'commission_invoicing' = 'commission_ledger') {
  const { data, error } = await admin.from('legal_rules').select('enabled').eq('key', key).maybeSingle()
  return !error && data?.enabled === true
}

export async function ledgerAccrue(admin: SupabaseClient, e: { charge: string; shop?: string | null; amount: number; fee: number; event: string }) {
  if (!e.shop || !/^(ch|py)_/.test(e.charge) || !(await ledgerEnabled(admin))) return false
  const { data } = await admin.rpc('commission_accrue', { p_charge: e.charge, p_shop: e.shop, p_order: null, p_charge_cents: e.amount,
    p_commission_cents: e.fee, p_currency: 'eur', p_event: e.event }).throwOnError()
  return data === true
}

export type LedgerKind = 'refund' | 'fee_refund' | 'dispute_lost'
export async function ledgerApply(admin: SupabaseClient, e: { charge: string; refunded: number; feeRefunded: number; kind: LedgerKind; event: string; shop?: string | null }) {
  if (!e.shop || !(await ledgerEnabled(admin))) return 0
  const { data } = await admin.rpc('commission_apply', { p_charge: e.charge, p_refunded_cents: e.refunded,
    p_stripe_fee_refunded_cents: e.feeRefunded, p_kind: e.kind, p_event: e.event }).throwOnError()
  return Number(data ?? 0)
}

// Stripe-reported amounts only. refund_application_fee is Stripe's own fee refund: read it, never assume or create it.
export function disputeLedgerKind(status: string): LedgerKind | null {
  return status === 'lost' ? 'dispute_lost' : null
}

export async function subscriptionDraft(admin: SupabaseClient, e: { shop?: string | null; invoice: string; paid: number; start: number; end: number }) {
  if (!e.shop || e.paid <= 0 || !(await ledgerEnabled(admin, 'commission_invoicing'))) return null
  const day = (t: number) => new Date(t * 1000).toISOString().slice(0, 10)
  const { data } = await admin.rpc('billing_subscription_draft', { p_shop: e.shop, p_stripe_invoice: e.invoice, p_amount_cents: e.paid,
    p_start: day(e.start), p_end: day(Math.max(e.end, e.start)), p_description: 'Абонамент (сума по Stripe; ДДС третиране не е потвърдено)' }).throwOnError()
  return (data as string) ?? null
}
