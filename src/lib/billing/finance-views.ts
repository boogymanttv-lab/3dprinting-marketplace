import type { SupabaseClient } from '@supabase/supabase-js'

// Mission 005J Phase 3 (T5/T6/T7): read models over the ledger. Service-role only (the ledger tables have no browser access).
// Three different numbers are kept apart on purpose and never added together:
//   credited  : the reduction shown on invoices / credit notes (an accounting fact)
//   returned  : commission Stripe REALLY gave back to the seller (reported by Stripe)
//   unreturned: credited but not returned by Stripe — still owed to the seller; nothing here pays it
export type LedgerTotals = { charges: number; charged: number; commission: number; credited: number; returned: number; unreturned: number; reconcile: number }
type Row = { charge_cents: number; commission_cents: number; credited_cents: number; stripe_fee_refunded_cents: number; unreturned_cents: number; reconcile_needed: boolean }

export function totalsOf(rows: Row[]): LedgerTotals {
  const t: LedgerTotals = { charges: rows.length, charged: 0, commission: 0, credited: 0, returned: 0, unreturned: 0, reconcile: 0 }
  for (const r of rows) {
    t.charged += r.charge_cents; t.commission += r.commission_cents; t.credited += r.credited_cents
    t.returned += r.stripe_fee_refunded_cents; t.unreturned += r.unreturned_cents; if (r.reconcile_needed) t.reconcile++
  }
  return t
}

const COLS = 'charge_id,shop_id,charge_cents,commission_cents,credited_cents,stripe_fee_refunded_cents,unreturned_cents,reconcile_needed,created_at'
export async function ledgerRows(admin: SupabaseClient, shopId?: string) {
  let q = admin.from('commission_charges').select(COLS).order('created_at', { ascending: false }).limit(5000)
  if (shopId) q = q.eq('shop_id', shopId)
  const { data } = await q.throwOnError()
  return (data ?? []) as (Row & { charge_id: string; shop_id: string; created_at: string })[]
}

export async function documentsWithLines(admin: SupabaseClient, opts: { shopId?: string; from?: string; to?: string; issuedOnly?: boolean } = {}) {
  let q = admin.from('billing_documents').select('id,number,doc_type,status,issued_at,related_document_id,shop_id,recipient_snapshot,tax_regime_code,period_start,period_end,net_cents,vat_cents,gross_cents,currency')
    .order('created_at', { ascending: false }).limit(2000)
  if (opts.shopId) q = q.eq('shop_id', opts.shopId)
  if (opts.issuedOnly) q = q.eq('status', 'issued')
  if (opts.from) q = q.gte('period_start', opts.from)
  if (opts.to) q = q.lte('period_end', opts.to)
  const { data: docs } = await q.throwOnError()
  const ids = (docs ?? []).map(d => d.id)
  const { data: lines } = ids.length ? await admin.from('billing_document_lines').select('document_id,line_no,description,charge_id,amount_cents').in('document_id', ids).order('line_no').throwOnError() : { data: [] }
  const numberOf = new Map((docs ?? []).map(d => [d.id, d.number as string | null]))
  return (docs ?? []).map(d => ({ ...d, related_number: d.related_document_id ? numberOf.get(d.related_document_id) ?? null : null,
    lines: (lines ?? []).filter(l => l.document_id === d.id) }))
}
