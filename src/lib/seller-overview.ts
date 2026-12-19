import type { SupabaseClient } from '@supabase/supabase-js'

/** Start of the current Bulgarian calendar month, including the applicable DST offset. */
export function sofiaMonthStart(now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Sofia', year: 'numeric', month: 'numeric' }).formatToParts(now)
  const year = Number(parts.find(p => p.type === 'year')?.value)
  const month = Number(parts.find(p => p.type === 'month')?.value)
  const midnight = Date.UTC(year, month - 1, 1)
  const zone = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Sofia', timeZoneName: 'shortOffset' })
    .formatToParts(new Date(midnight - 12 * 3600000)).find(p => p.type === 'timeZoneName')?.value
  const offset = Number(zone?.match(/GMT\+(\d+)/)?.[1])
  if (!Number.isFinite(offset)) throw new Error('Unsupported Sofia offset')
  return new Date(midnight - offset * 3600000).toISOString()
}

/** Confirmed Live card turnover by payment event date. Offline orders do not prove receipt of money. */
export async function monthlyConfirmedCardValue(shopId: string): Promise<number | null> {
  try {
    const { billingDb } = await import('@/lib/stripe')
    const { admin, live } = await billingDb()
    if (!live) return null
    const since = Math.floor(Date.parse(sofiaMonthStart()) / 1000)
    const seen = new Set<string>()
    let total = 0
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await admin.from('billing_events')
        .select('ref,billing_checkouts!inner(shop_id,kind,state,amount)')
        .eq('billing_checkouts.shop_id', shopId).eq('billing_checkouts.kind', 'order_payment')
        .eq('billing_checkouts.state', 'paid').eq('snapshot->>action', 'pay')
        .gte('created', since).order('account').order('event_id').range(offset, offset + 999)
      if (error || !data) return null
      for (const row of data) {
        const checkout = Array.isArray(row.billing_checkouts) ? row.billing_checkouts[0] : row.billing_checkouts
        if (checkout && row.ref && !seen.has(row.ref)) {
          seen.add(row.ref)
          total += Number(checkout.amount)
        }
      }
      if (data.length < 1000) return total / 100
    }
  } catch { return null }
}

/** Open requests in categories represented by this shop's active listings, without an existing offer. */
export async function relevantRequestCount(db: SupabaseClient, shopId: string): Promise<number | null> {
  const categories = new Set<string>()
  const offered = new Set<string>()
  for (let offset = 0; ; offset += 1000) {
    const [listings, offers] = await Promise.all([
      db.from('listings').select('category_id').eq('shop_id', shopId).eq('is_active', true).eq('is_request_order', false).order('id').range(offset, offset + 999),
      db.from('request_offers').select('request_id').eq('shop_id', shopId).order('id').range(offset, offset + 999),
    ])
    if (listings.error || offers.error || !listings.data || !offers.data) return null
    for (const row of listings.data) if (row.category_id) categories.add(row.category_id)
    for (const row of offers.data) offered.add(row.request_id)
    if (listings.data.length < 1000 && offers.data.length < 1000) break
  }
  if (!categories.size) return 0
  let count = 0
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await db.from('requests').select('id').eq('status', 'open')
      .in('category_id', [...categories]).order('id').range(offset, offset + 999)
    if (error || !data) return null
    count += data.filter(row => !offered.has(row.id)).length
    if (data.length < 1000) return count
  }
}
