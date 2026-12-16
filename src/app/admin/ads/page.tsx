import { redirect } from 'next/navigation'
import { getCurrentUserAndRole, hasMinRole } from '@/lib/admin-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { DashboardHeader } from '@/components/dashboard/PageHeader'
import { AdsAdmin, type AdRow } from './AdsAdmin'

export const dynamic = 'force-dynamic'

export default async function AdminAdsPage() {
  const { user, role } = await getCurrentUserAndRole()
  if (!user) redirect('/login?redirectTo=/admin/ads')
  if (!hasMinRole(role, 'operator')) redirect('/admin')

  const admin = createAdminClient()
  const [{ data: campaigns }, { data: stats }, { data: shops }] = await Promise.all([
    admin.from('ad_campaigns').select('*').order('created_at', { ascending: false }),
    admin.from('ad_daily_stats').select('campaign_id, impressions, clicks'),
    admin.from('shops').select('id, name').order('name').limit(500),
  ])
  const totals = new Map<string, { impressions: number; clicks: number }>()
  for (const s of stats ?? []) {
    const t = totals.get(s.campaign_id) ?? { impressions: 0, clicks: 0 }
    t.impressions += s.impressions; t.clicks += s.clicks
    totals.set(s.campaign_id, t)
  }
  const shopName = new Map((shops ?? []).map(s => [s.id, s.name]))
  const rows: AdRow[] = (campaigns ?? []).map(c => ({
    id: c.id, title: c.title, advertiser: c.advertiser, slot: c.slot, image_url: c.image_url, image_alt: c.image_alt,
    target_url: c.target_url, status: c.status, starts_at: c.starts_at, ends_at: c.ends_at,
    shop_name: c.shop_id ? shopName.get(c.shop_id) ?? null : null,
    impressions: totals.get(c.id)?.impressions ?? 0, clicks: totals.get(c.id)?.clicks ?? 0,
  }))

  return (
    <div>
      <DashboardHeader title="Реклама" description="Собствени кампании на началната страница. Управляват се ръчно; няма платени рекламни мрежи и външни скриптове." />
      <AdsAdmin rows={rows} shops={shops ?? []} />
    </div>
  )
}
