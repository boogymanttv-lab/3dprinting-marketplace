import { notFound, redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { DashboardHeader } from '@/components/dashboard/PageHeader'
import { adsEnabled, placementBuyable, type AdPlacement } from '@/lib/ads'
import type { Listing } from '@/types'
import { AdsSeller, type SellerCampaignRow } from './AdsSeller'

export const dynamic = 'force-dynamic'

// 005J seller side: create a campaign (what, where, when, preview, price), send it for approval, pay after approval, follow statistics and history. 404 while PRINTINGBG_ADS is off.
export default async function SellerAdsPage({ searchParams }: { searchParams: Promise<{ paid?: string; cancelled?: string }> }) {
  if (!adsEnabled()) notFound()
  const params = await searchParams
  const { data: { user } } = await (await createClient()).auth.getUser()
  if (!user) redirect('/login?redirectTo=/dashboard/ads')
  const admin = createAdminClient()
  const { data: shop } = await admin.from('shops').select('id, name, slug, logo_url, city, description, rating, review_count, is_active').eq('owner_id', user.id).maybeSingle()
  if (!shop) redirect('/open-shop')

  const [{ data: settings }, { data: placements }, { data: campaigns }, { data: listings }] = await Promise.all([
    admin.from('ad_settings').select('sales_enabled, max_ahead_days').eq('singleton', true).single(),
    admin.from('ad_placements').select('key, kind, label, description, capacity, enabled, price_per_day_cents, price_published, min_days, max_days').eq('enabled', true).order('sort_order'),
    admin.from('ad_campaigns').select('id, kind, slot, title, status, starts_at, ends_at, days, amount_cents, review_note, image_url, refund_needed, created_at').eq('owner_id', user.id).order('created_at', { ascending: false }).limit(100),
    admin.from('listings').select('*, shop:shops!inner(id, name, city, rating, is_active, created_at, verified_at, top_at, stripe_connect_charges_enabled), category:categories(id, name, slug)')
      .eq('shop_id', shop.id).eq('is_active', true).eq('is_request_order', false).order('created_at', { ascending: false }).limit(100),
  ])
  const ids = (campaigns ?? []).map(c => c.id)
  const { data: stats } = ids.length ? await admin.from('ad_daily_stats').select('campaign_id, impressions, clicks').in('campaign_id', ids) : { data: [] }
  const totals = new Map<string, { impressions: number; clicks: number }>()
  for (const s of stats ?? []) { const t = totals.get(s.campaign_id) ?? { impressions: 0, clicks: 0 }; t.impressions += s.impressions; t.clicks += s.clicks; totals.set(s.campaign_id, t) }
  const rows: SellerCampaignRow[] = (campaigns ?? []).map(c => ({ ...c, impressions: totals.get(c.id)?.impressions ?? 0, clicks: totals.get(c.id)?.clicks ?? 0 })) as SellerCampaignRow[]
  const list = ((placements ?? []) as AdPlacement[]).map(p => ({ ...p, price_per_day_cents: p.price_published ? p.price_per_day_cents : null, buyable: placementBuyable(p) }))

  return (
    <div className="max-w-5xl">
      <DashboardHeader title="Реклама" description="Промотирай обява, магазин или банер. Виждаш как ще изглежда преди да платиш; всяка кампания се одобрява от екипа." />
      {params.paid === '1' && <p role="status" className="mb-6 rounded-lg border border-success/20 bg-success-soft px-4 py-3 text-sm text-success">Плащането е изпратено. Кампанията се потвърждава автоматично и ще стартира в избраната дата — обнови след минута, за да видиш състоянието ѝ.</p>}
      {params.cancelled === '1' && <p role="status" className="mb-6 rounded-lg border border-line bg-subtle px-4 py-3 text-sm text-muted">Плащането беше отказано. Кампанията остава одобрена — можеш да платиш по-късно, докато резервацията е валидна.</p>}
      <AdsSeller salesEnabled={Boolean(settings?.sales_enabled)} maxAhead={settings?.max_ahead_days ?? 60} placements={list}
        listings={(listings ?? []) as unknown as Listing[]} shop={{ ...shop, rating: Number(shop.rating ?? 0), review_count: shop.review_count ?? 0 }} rows={rows} />
    </div>
  )
}
