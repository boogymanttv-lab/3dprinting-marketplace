import { adResponse, sellerContext } from '@/lib/ads-server'
import { adWindow, placementBuyable, type AdPlacement } from '@/lib/ads'

export const dynamic = 'force-dynamic'

// Placements with the PUBLISHED price and, for a chosen start and duration, the free capacity. Unpublished prices are never exposed as numbers.
export async function GET(request: Request) {
  return adResponse(async () => {
    const { admin } = await sellerContext()
    const url = new URL(request.url)
    const days = Number(url.searchParams.get('days')), win = adWindow(url.searchParams.get('start'), days)
    const [{ data: rows }, { data: settings }] = await Promise.all([
      admin.from('ad_placements').select('key, kind, label, description, capacity, enabled, price_per_day_cents, price_published, min_days, max_days').eq('enabled', true).order('sort_order'),
      admin.from('ad_settings').select('sales_enabled, max_ahead_days').eq('singleton', true).single(),
    ])
    const placements = await Promise.all(((rows ?? []) as AdPlacement[]).map(async p => {
      const buyable = placementBuyable(p)
      const availability = win && buyable ? (await admin.rpc('ad_availability', { p_slot: p.key, p_start: win.starts_at, p_days: days })).data : null
      return { ...p, price_per_day_cents: p.price_published ? p.price_per_day_cents : null, buyable, availability }
    }))
    return { sales_enabled: Boolean(settings?.sales_enabled), max_ahead_days: settings?.max_ahead_days ?? 60, placements }
  })
}
