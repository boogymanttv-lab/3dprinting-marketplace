import Link from 'next/link'
import { redirect } from 'next/navigation'
import { BarChart3 } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { ORDER_STATUS_LABELS, type OrderStatus } from '@/types'
import { DashboardHeader, StatCard } from '@/components/dashboard/PageHeader'
import { EmptyState } from '@/components/ui/States'
import { SellerGrowth } from '@/components/growth/SellerGrowth'
import { WeeklyChart, weeklySeries } from '@/components/dashboard/WeeklyChart'

export const dynamic = 'force-dynamic'

// Counts from the shop's own records: listing views (listings.view_count), orders by status
// and offers on requests. Nothing is estimated or extrapolated.
export default async function StatsPage({ searchParams }: { searchParams: Promise<{ days?: string }> }) {
  const requestedDays = Number((await searchParams).days)
  const days = [7, 30, 90].includes(requestedDays) ? requestedDays : 30
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login?redirectTo=/dashboard/stats')

  const { data: shop } = await supabase.from('my_shop').select('id, total_sales').eq('owner_id', user.id).maybeSingle()
  if (!shop) redirect('/open-shop')

  const [{ data: listings }, { data: orders }, { data: offers }] = await Promise.all([
    supabase.from('listings').select('id, title, view_count, is_active').eq('shop_id', shop.id).eq('is_request_order', false),
    supabase.from('orders').select('status, created_at, total_amount').eq('shop_id', shop.id),
    supabase.from('request_offers').select('status').eq('shop_id', shop.id),
  ])

  const views = (listings ?? []).reduce((total, listing) => total + (listing.view_count ?? 0), 0)
  const top = [...(listings ?? [])].sort((a, b) => (b.view_count ?? 0) - (a.view_count ?? 0)).slice(0, 8)
  const maxViews = Math.max(1, ...top.map(listing => listing.view_count ?? 0))
  const orderCounts = new Map<string, number>()
  for (const order of orders ?? []) orderCounts.set(order.status, (orderCounts.get(order.status) ?? 0) + 1)
  const accepted = (offers ?? []).filter(offer => offer.status === 'accepted').length

  return (
    <div className="max-w-5xl">
      <DashboardHeader title="Статистика" description="Прегледи на обявите, поръчки по статус и оферти по заявки." />

      <SellerGrowth shopId={shop.id} days={days} />
      <div className="mb-8 grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        <StatCard label="Прегледи на обяви" value={views.toLocaleString('bg-BG')} hint="Общо за всички обяви" />
        <StatCard label="Поръчки" value={(orders ?? []).length} href="/dashboard/orders" hint={`${shop.total_sales ?? 0} отчетени продажби`} />
        <StatCard label="Изпратени оферти" value={(offers ?? []).length} href="/dashboard/requests" />
        <StatCard label="Приети оферти" value={accepted} href="/dashboard/requests" />
      </div>

      <section aria-labelledby="weekly" className="mb-6 rounded-xl border border-line bg-white p-5">
        <div className="mb-5 flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="weekly" className="font-semibold text-ink">Поръчки по седмици</h2>
          <p className="text-xs text-muted">Последни 12 седмици · без отменените</p>
        </div>
        <WeeklyChart points={weeklySeries(orders ?? [])} title="Поръчки по седмици за последните 12 седмици" />
      </section>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <section aria-labelledby="top-listings" className="rounded-xl border border-line bg-white p-5">
          <h2 id="top-listings" className="mb-4 font-semibold text-ink">Най-разглеждани обяви</h2>
          {top.length === 0 || views === 0 ? (
            <EmptyState className="border-0 bg-transparent py-8" icon={<BarChart3 size={20} aria-hidden="true" />}
              title="Още няма прегледи" description="Прегледите се броят, когато купувачи отварят страниците на обявите ти." />
          ) : (
            <ol className="space-y-3">
              {top.map(listing => (
                <li key={listing.id}>
                  <div className="mb-1 flex items-center justify-between gap-3 text-sm">
                    <Link href={`/listings/${listing.id}`} className="truncate text-ink hover:text-gold">{listing.title}</Link>
                    <span className="shrink-0 font-mono text-[13px] text-muted">{listing.view_count ?? 0}</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-sand" aria-hidden="true">
                    <div className="h-full rounded-full bg-ink" style={{ width: `${((listing.view_count ?? 0) / maxViews) * 100}%` }} />
                  </div>
                </li>
              ))}
            </ol>
          )}
        </section>

        <section aria-labelledby="orders-by-status" className="rounded-xl border border-line bg-white p-5">
          <h2 id="orders-by-status" className="mb-4 font-semibold text-ink">Поръчки по статус</h2>
          {orderCounts.size === 0 ? <p className="text-sm text-muted">Още няма поръчки.</p> : (
            <dl className="divide-y divide-line text-sm">
              {(Object.keys(ORDER_STATUS_LABELS) as OrderStatus[]).filter(status => orderCounts.has(status)).map(status => (
                <div key={status} className="flex items-center justify-between py-2.5">
                  <dt className="text-muted">{ORDER_STATUS_LABELS[status]}</dt>
                  <dd className="font-semibold text-ink">{orderCounts.get(status)}</dd>
                </div>
              ))}
            </dl>
          )}
        </section>
      </div>
    </div>
  )
}
