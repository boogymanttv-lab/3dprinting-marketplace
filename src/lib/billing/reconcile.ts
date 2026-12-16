import type Stripe from 'stripe'
import type { SupabaseClient } from '@supabase/supabase-js'
import { ledgerAccrue, ledgerApply, ledgerEnabled } from './ledger'

// Mission 005J Phase 3b: recovery of financial events the webhook never delivered (or delivered before the ledger was switched on).
// Source of truth: our own paid order_payment bindings (accrual) and Stripe itself (refunds, commission Stripe returned, lost disputes).
// Everything goes through the same idempotent ledger functions; event ids are derived from the observed Stripe state, so running it twice,
// or racing the webhook, changes nothing. Read-only towards Stripe; bounded; never creates a refund, transfer or payout.

export type LedgerRow = { refunded_cents: number; stripe_fee_refunded_cents: number }
export type StripeView = { refunded: number; feeRefunded: number; lostDisputes: string[] }
/** Pure: what must be applied given the ledger and what Stripe reports. Values only ever grow (never lowered). */
export function reconcileActions(row: LedgerRow, s: StripeView, charge: string) {
  const out: { kind: 'refund' | 'dispute_lost'; refunded: number; feeRefunded: number; event: string }[] = []
  if (s.refunded > row.refunded_cents || s.feeRefunded > row.stripe_fee_refunded_cents) {
    out.push({ kind: 'refund', refunded: Math.max(s.refunded, row.refunded_cents), feeRefunded: Math.max(s.feeRefunded, row.stripe_fee_refunded_cents),
      event: `recon:${charge}:${s.refunded}:${s.feeRefunded}` })
  }
  for (const id of s.lostDisputes) out.push({ kind: 'dispute_lost', refunded: 0, feeRefunded: 0, event: `recon:dispute:${id}` })
  return out
}

export async function reconcileLedger(admin: SupabaseClient, stripe: Stripe, opts: { limit?: number } = {}) {
  const report = { accrued: 0, applied: 0, checked: 0, failed: 0, skipped: false }
  if (!(await ledgerEnabled(admin))) return { ...report, skipped: true }
  const { data: paid } = await admin.from('billing_checkouts').select('id,shop_id,account_id,amount,fee,charge')
    .eq('kind', 'order_payment').eq('state', 'paid').not('charge', 'is', null).not('shop_id', 'is', null).not('account_id', 'is', null)
    .order('created_at', { ascending: false }).limit(500).throwOnError()
  const bindings = new Map((paid ?? []).map(b => [b.charge as string, b]))
  const { data: known } = bindings.size ? await admin.from('commission_charges').select('charge_id,refunded_cents,stripe_fee_refunded_cents,reconciled_at')
    .in('charge_id', [...bindings.keys()]).throwOnError() : { data: [] }
  const have = new Map((known ?? []).map(k => [k.charge_id as string, k]))
  for (const [charge, b] of bindings) {
    if (have.has(charge)) continue
    try {
      if (await ledgerAccrue(admin, { charge, shop: b.shop_id, amount: b.amount, fee: b.fee, event: 'recon:accrual:' + charge })) report.accrued++
      have.set(charge, { charge_id: charge, refunded_cents: 0, stripe_fee_refunded_cents: 0, reconciled_at: null })
    } catch { report.failed++ }
  }
  // oldest-checked first, bounded: Stripe is contacted only for this many charges per run
  const due = [...have.values()].sort((a, b) => String(a.reconciled_at ?? '').localeCompare(String(b.reconciled_at ?? ''))).slice(0, opts.limit ?? 20)
  for (const row of due) {
    const b = bindings.get(row.charge_id as string); if (!b) continue
    try {
      const opt = { stripeAccount: b.account_id as string }
      const charge = await stripe.charges.retrieve(row.charge_id as string, {}, opt)
      const feeId = typeof charge.application_fee === 'string' ? charge.application_fee : charge.application_fee?.id
      const feeRefunded = feeId ? (await stripe.applicationFees.retrieve(feeId)).amount_refunded : 0
      const lost = charge.disputed ? (await stripe.disputes.list({ charge: charge.id, limit: 5 }, opt)).data.filter(d => d.status === 'lost').map(d => d.id) : []
      for (const a of reconcileActions(row as LedgerRow, { refunded: charge.amount_refunded, feeRefunded, lostDisputes: lost }, charge.id)) {
        await ledgerApply(admin, { charge: charge.id, shop: b.shop_id, refunded: a.refunded, feeRefunded: a.feeRefunded, kind: a.kind, event: a.event }); report.applied++
      }
      await admin.from('commission_charges').update({ reconciled_at: new Date().toISOString() }).eq('charge_id', charge.id)
      report.checked++
    } catch { report.failed++ }
  }
  return report
}
