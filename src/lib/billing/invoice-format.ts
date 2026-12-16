// Mission 005J Phase 3: pure helpers (no I/O) for the invoice flow: money, billing period, recipient snapshot (U7) and the accounting CSV (T7).

export const eur = (cents: number) => (cents < 0 ? '-' : '') + Math.floor(Math.abs(cents) / 100) + '.' + String(Math.abs(cents) % 100).padStart(2, '0')

/** Previous calendar month in UTC as [start, end] ISO dates. */
export function previousMonth(now: Date) {
  const y = now.getUTCFullYear(), m = now.getUTCMonth()
  const start = new Date(Date.UTC(y, m - 1, 1)), end = new Date(Date.UTC(y, m, 0))
  return { start: start.toISOString().slice(0, 10), end: end.toISOString().slice(0, 10) }
}

type Shop = { name?: string | null; company_name?: string | null; eik?: string | null; vat_number?: string | null; company_address?: string | null }
type Private = { legal_name?: string | null; legal_address?: string | null; tin?: string | null; contact_email?: string | null } | null

/** U7: the recipient of an invoice is frozen on the document. The seller's declared private data wins over the older company fields.
 *  Returns null when the legal name is missing: no document is issued to an unnamed recipient. Nothing is invented. */
export function recipientSnapshot(shop: Shop, priv: Private, accountEmail?: string | null) {
  const name = (priv?.legal_name || shop.company_name || '').trim()
  if (!name) return null
  const clean = (v?: string | null) => (v ?? '').trim() || null
  return { name, address: clean(priv?.legal_address) ?? clean(shop.company_address), tax_id: clean(priv?.tin) ?? clean(shop.eik),
    vat_number: clean(shop.vat_number), email: clean(priv?.contact_email) ?? clean(accountEmail) }
}

// CSV: RFC 4180 quoting, UTF-8 BOM for Excel, and a leading apostrophe on cells that start with a formula character (CSV injection).
const cell = (v: unknown) => {
  let s = v == null ? '' : String(v)
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = "'" + s
  return /[",\r\n;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s
}
export const CSV_HEADER = ['document_number', 'document_type', 'status', 'issued_at', 'related_document', 'shop_id', 'recipient', 'recipient_tax_id', 'recipient_vat',
  'tax_regime', 'period_start', 'period_end', 'line_no', 'line_description', 'charge_id', 'line_amount', 'net', 'vat', 'gross', 'currency']
type Doc = { number: string | null; doc_type: string; status: string; issued_at: string | null; related_number?: string | null; shop_id: string; recipient_snapshot: { name?: string; tax_id?: string; vat_number?: string } | null
  tax_regime_code: string | null; period_start: string; period_end: string; net_cents: number; vat_cents: number; gross_cents: number; currency: string
  lines: { line_no: number; description: string; charge_id: string | null; amount_cents: number }[] }
export function accountingCsv(docs: Doc[]) {
  const rows: unknown[][] = [CSV_HEADER]
  for (const d of docs) for (const l of d.lines.length ? d.lines : [null]) rows.push([d.number, d.doc_type, d.status, d.issued_at, d.related_number, d.shop_id, d.recipient_snapshot?.name,
    d.recipient_snapshot?.tax_id, d.recipient_snapshot?.vat_number, d.tax_regime_code, d.period_start, d.period_end, l?.line_no, l?.description, l?.charge_id,
    l ? eur(l.amount_cents) : '', eur(d.net_cents), eur(d.vat_cents), eur(d.gross_cents), d.currency])
  return '\uFEFF' + rows.map(r => r.map(cell).join(',')).join('\r\n') + '\r\n'
}
