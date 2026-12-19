import { catalogPlan } from '../plans/catalog'

export const revenueKinds = ['subscriptions', 'studio', 'ads', 'marketplace'] as const
export type RevenueKind = typeof revenueKinds[number]
export const revenueLabels: Record<RevenueKind, string> = {
  subscriptions: 'Абонаменти', studio: 'AI Studio', ads: 'Реклама', marketplace: 'Marketplace комисиони',
}
export type FinancialRow = {
  key: string; aliases: string[]; kind: RevenueKind; at: string; customer: string; service: string
  gross: number; refund: number | null; stripeFee: number | null; actualCost: number | null; reserved: number | null
  credits: number | null; gmv: number | null; status: string; reconcile: boolean; stripeRef: string | null
  documentId?: string
  connectedAccount?: string
}
export type SubscriptionCoverage = { ref: string; created: number; until: number; plan: string }
export type StudioExpense = { at: string; actualCost: number | null; reserved: number | null; id?:string; credits?:number|null; administrative?:boolean; status?:string }

export function studioOpenReserve(state: string | undefined, costMicros: number | null | undefined, reserved: number | null) {
  return (state === 'succeeded' || state === 'failed') && costMicros != null ? 0 : reserved
}

const dayFormat = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Sofia', year: 'numeric', month: '2-digit', day: '2-digit' })
export const sofiaDay = (d: Date) => dayFormat.format(d)
const addDays = (day: string, n: number) => new Date(Date.parse(day + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10)
// Find the first instant of the local calendar day, including DST changes.
export function sofiaMidnight(day: string): number {
  const center = Date.parse(day + 'T00:00:00Z')
  if (!Number.isFinite(center) || !/^\d{4}-\d{2}-\d{2}$/.test(day) || new Date(center).toISOString().slice(0, 10) !== day) throw Error('Invalid date')
  let lo = center - 86400000, hi = center + 86400000
  while (hi - lo > 1) { const mid = Math.floor((lo + hi) / 2); if (sofiaDay(new Date(mid)) < day) lo = mid; else hi = mid }
  return hi
}
export const periods = ['today','yesterday','7d','30d','month','year','all','custom'] as const
export type Period = typeof periods[number]
export const periodLabels: Record<Period,string> = {
  today:'Днес', yesterday:'Вчера', '7d':'Последните 7 дни', '30d':'Последните 30 дни',
  month:'Текущ месец', year:'Текуща година', all:'Целият период', custom:'Персонализиран',
}
export function periodRange(period: Period, now = new Date(), from?: string, to?: string) {
  const today = sofiaDay(now)
  let start: string | null = null, end = addDays(today, 1)
  if (period === 'today') start = today
  if (period === 'yesterday') { start = addDays(today, -1); end = today }
  if (period === '7d') start = addDays(today, -6)
  if (period === '30d') start = addDays(today, -29)
  if (period === 'month') start = today.slice(0, 7) + '-01'
  if (period === 'year') start = today.slice(0, 4) + '-01-01'
  if (period === 'custom') {
    if (!from || !to || sofiaMidnight(from) > sofiaMidnight(to)) throw Error('Invalid period')
    start = from; end = addDays(to, 1)
  }
  return { start, end, from: start ? sofiaMidnight(start) : -Infinity, to: sofiaMidnight(end) }
}
// A provider object may be seen by several webhook types. Only a single canonical row may contribute.
export function uniqueRows(rows: FinancialRow[]): FinancialRow[] {
  const seen = new Set<string>(), result: FinancialRow[] = []
  for (const row of rows) {
    const keys = [row.key, ...row.aliases].filter(Boolean)
    if (keys.some(k => seen.has(k))) { keys.forEach(k => seen.add(k)); continue }
    keys.forEach(k => seen.add(k)); result.push(row)
  }
  return result
}
export function summarize(rows: FinancialRow[], range: ReturnType<typeof periodRange>, expenses: StudioExpense[] = []) {
  const selected = uniqueRows(rows).filter(r => { const t = Date.parse(r.at); return t >= range.from && t < range.to })
  const kinds = Object.fromEntries(revenueKinds.map(k => [k, 0])) as Record<RevenueKind, number>
  const days = new Map<string, { gross: number; refund: number; costs: number; incomplete: boolean; subscriptions: number }>()
  let gross = 0, refunds = 0, fees = 0, costs = 0, reserved = 0, gmv = 0, pending = 0
  let refundMissing = 0, feeMissing = 0, costMissing = 0
  for (const r of selected) {
    gross += r.gross; kinds[r.kind] += r.gross; gmv += r.gmv ?? 0; reserved += r.reserved ?? 0
    refunds += r.refund ?? 0; fees += r.stripeFee ?? 0; costs += r.actualCost ?? 0
    if (r.refund === null) refundMissing++
    if (r.stripeFee === null) feeMissing++
    if (r.kind === 'studio' && r.actualCost === null) costMissing++
    if (r.reconcile) pending++
    const day = sofiaDay(new Date(r.at)), d = days.get(day) ?? { gross:0, refund:0, costs:0, incomplete:false, subscriptions:0 }
    d.gross += r.gross; d.refund += r.refund ?? 0; d.costs += (r.stripeFee ?? 0) + (r.actualCost ?? 0)
    d.incomplete ||= r.refund === null || r.stripeFee === null || (r.kind === 'studio' && r.actualCost === null)
    if (r.kind === 'subscriptions') d.subscriptions += r.gross
    days.set(day, d)
  }
  for (const e of expenses) {
    const t = Date.parse(e.at)
    if (t < range.from || t >= range.to || !Number.isFinite(t)) continue
    costs += e.actualCost ?? 0; reserved += e.reserved ?? 0
    if (e.actualCost === null) costMissing++
    const day = sofiaDay(new Date(e.at)), d = days.get(day) ?? { gross:0, refund:0, costs:0, incomplete:false, subscriptions:0 }
    d.costs += e.actualCost ?? 0; d.incomplete ||= e.actualCost === null; days.set(day, d)
  }
  return { rows:selected.sort((a,b) => b.at.localeCompare(a.at)), kinds, days:[...days].sort(([a],[b]) => a.localeCompare(b)),
    gross, refunds, fees, costs, reserved, gmv, pending, refundMissing, feeMissing, costMissing,
    afterRefunds: refundMissing ? null : gross - refunds,
    net: refundMissing || feeMissing || costMissing ? null : gross - refunds - fees - costs }
}
export function recurringAt(coverage: SubscriptionCoverage[], at: number) {
  const latest = new Map<string, SubscriptionCoverage>()
  for (const c of coverage) if (c.created * 1000 <= at && c.until * 1000 > at && (!latest.has(c.ref) || latest.get(c.ref)!.created < c.created)) latest.set(c.ref, c)
  let mrr = 0, count = 0
  for (const c of latest.values()) { const plan = catalogPlan(c.plan); if (plan && plan.priceCents > 0) { mrr += plan.priceCents; count++ } }
  return { mrr, count }
}
