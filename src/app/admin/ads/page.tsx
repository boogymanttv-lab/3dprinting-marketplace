import { redirect } from 'next/navigation'
import { getCurrentUserAndRole, hasMinRole } from '@/lib/admin-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { DashboardHeader } from '@/components/dashboard/PageHeader'
import { AdsAdmin, type AdRow } from './AdsAdmin'
import { AdsMarket, type MarketRow } from './AdsMarket'
import type { AdPlacement } from '@/lib/ads'

export const dynamic = 'force-dynamic'

export default async function AdminAdsPage() {
  const { user, role } = await getCurrentUserAndRole()
  if (!user) redirect('/login?redirectTo=/admin/ads')
  if (!hasMinRole(role, 'operator')) redirect('/admin')

  const admin = createAdminClient()
  const [{ data: campaigns }, { data: stats }, { data: shops }, { data: sellerCampaigns }, { data: placements }, { data: settings }] = await Promise.all([
    admin.from('ad_campaigns').select('*').is('owner_id', null).order('created_at', { ascending: false }),
    admin.from('ad_daily_stats').select('campaign_id, impressions, clicks'),
    admin.from('shops').select('id, name').order('name').limit(500),
    admin.from('ad_campaigns').select('id, kind, slot, title, status, starts_at, ends_at, days, amount_cents, shop_id, listing_id, target_url, image_url, review_note, refund_needed, paid_at').not('owner_id', 'is', null).order('created_at', { ascending: false }).limit(300),
    admin.from('ad_placements').select('key, kind, label, description, capacity, enabled, price_per_day_cents, price_published, min_days, max_days').order('sort_order'),
    admin.from('ad_settings').select('sales_enabled, max_ahead_days, max_open_per_owner').eq('singleton', true).single(),
  ])
  const sellerIds = (sellerCampaigns ?? []).map(c => c.id)
  const listingIds = (sellerCampaigns ?? []).map(c => c.listing_id).filter(Boolean)
  const [{ data: events }, { data: listingRows }] = await Promise.all([
    sellerIds.length ? admin.from('ad_campaign_events').select('campaign_id, action, at, note').in('campaign_id', sellerIds).order('at', { ascending: false }).limit(1500) : { data: [] },
    listingIds.length ? admin.from('listings').select('id, title').in('id', listingIds) : { data: [] },
  ])
  const totals = new Map<string, { impressions: number; clicks: number }>()
  for (const s of stats ?? []) {
    const t = totals.get(s.campaign_id) ?? { impressions: 0, clicks: 0 }
    t.impressions += s.impressions; t.clicks += s.clicks
    totals.set(s.campaign_id, t)
  }
  const listingTitle = new Map((listingRows ?? []).map(l => [l.id, l.title]))
  const shopName = new Map((shops ?? []).map(s => [s.id, s.name]))
  const rows: AdRow[] = (campaigns ?? []).map(c => ({
    id: c.id, title: c.title, advertiser: c.advertiser, slot: c.slot, image_url: c.image_url, image_alt: c.image_alt,
    target_url: c.target_url, status: c.status, starts_at: c.starts_at, ends_at: c.ends_at,
    shop_name: c.shop_id ? shopName.get(c.shop_id) ?? null : null,
    impressions: totals.get(c.id)?.impressions ?? 0, clicks: totals.get(c.id)?.clicks ?? 0,
  }))

  const market: MarketRow[] = (sellerCampaigns ?? []).map(c => ({
    id: c.id, kind: c.kind, slot: c.slot, title: c.title, status: c.status, starts_at: c.starts_at, ends_at: c.ends_at, days: c.days, amount_cents: c.amount_cents,
    shop_name: c.shop_id ? shopName.get(c.shop_id) ?? null : null, target_url: c.target_url, image_url: c.image_url, listing_title: c.listing_id ? listingTitle.get(c.listing_id) ?? null : null,
    review_note: c.review_note, refund_needed: c.refund_needed, paid_at: c.paid_at, impressions: totals.get(c.id)?.impressions ?? 0, clicks: totals.get(c.id)?.clicks ?? 0,
    history: (events ?? []).filter(e => e.campaign_id === c.id).map(e => ({ action: e.action, at: e.at, note: e.note })),
  }))

  return (
    <div className="space-y-10">
      <DashboardHeader title="Реклама" description="Платена реклама на производителите (одобрение, цени, позиции, статистика) и собствени кампании. Няма външни рекламни мрежи и скриптове." />
      <AdsMarket placements={(placements ?? []) as AdPlacement[]} settings={settings ?? { sales_enabled: false, max_ahead_days: 60, max_open_per_owner: 10 }} rows={market} superAdmin={role === 'super_admin'} />
      <div>
        <h2 className="mb-4 text-lg font-semibold text-ink">Собствени кампании на платформата</h2>
        <AdsAdmin rows={rows} shops={shops ?? []} />
      </div>
    </div>
  )
}
