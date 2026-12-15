import Link from 'next/link'
import { redirect } from 'next/navigation'
import { ArrowRight, Package } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { formatPrice, formatRelativeTime } from '@/lib/utils'
import { ORDER_STATUS_COLORS, ORDER_STATUS_LABELS, type OrderStatus } from '@/types'
import { DashboardHeader, StatCard } from '@/components/dashboard/PageHeader'
import { ButtonLink } from '@/components/ui/Button'
import { EmptyState } from '@/components/ui/States'

export const dynamic = 'force-dynamic'

const ACTIVE: OrderStatus[] = ['new', 'accepted', 'processing', 'shipped']

export default async function AccountPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login?redirectTo=/account')

  const [profile, orders, activeOrders, requests, favorites, unread] = await Promise.all([
    supabase.from('profiles').select('full_name').eq('id', user.id).maybeSingle(),
    supabase.from('orders').select('id, listing_title, total_amount, status, created_at, shop:shops(name)')
      .eq('buyer_id', user.id).order('created_at', { ascending: false }).limit(5),
    supabase.from('orders').select('id', { count: 'exact', head: true }).eq('buyer_id', user.id).in('status', ACTIVE),
    supabase.from('requests').select('id', { count: 'exact', head: true }).eq('buyer_id', user.id).eq('status', 'open'),
    supabase.from('favorites').select('listing_id', { count: 'exact', head: true }).eq('user_id', user.id),
    supabase.from('order_notifications').select('order_id', { count: 'exact', head: true }).eq('recipient_id', user.id).is('read_at', null),
  ])
  const name = profile.data?.full_name?.trim().split(/\s+/)[0]

  return (
    <div className="max-w-5xl">
      <DashboardHeader
        title={name ? `Здравей, ${name}` : 'Моят профил'}
        description="Поръчки, заявки и съобщения на едно място."
        actions={<ButtonLink href="/requests/new" variant="accent" trailing={<ArrowRight size={16} aria-hidden="true" />}>Нова заявка</ButtonLink>}
      />

      <div className="mb-10 grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        <StatCard label="Активни поръчки" value={activeOrders.count ?? 0} href="/dashboard/my-orders" />
        <StatCard label="Отворени заявки" value={requests.count ?? 0} href="/account/requests" />
        <StatCard label="Любими" value={favorites.count ?? 0} href="/favorites" />
        <StatCard label="Непрочетени известия" value={unread.count ?? 0} href="/account/notifications" />
      </div>

      <section aria-labelledby="recent-orders">
        <div className="mb-4 flex items-center justify-between">
          <h2 id="recent-orders" className="text-lg font-semibold text-ink">Последни поръчки</h2>
          <Link href="/dashboard/my-orders" className="text-sm font-medium text-muted hover:text-ink">Всички поръчки →</Link>
        </div>
        {(orders.data?.length ?? 0) === 0 ? (
          <EmptyState icon={<Package size={20} aria-hidden="true" />} title="Още нямаш поръчки"
            description="Разгледай каталога или публикувай заявка за изработка по твоя идея."
            action={<ButtonLink href="/listings" variant="secondary">Към каталога</ButtonLink>} />
        ) : (
          <ul className="divide-y divide-line rounded-xl border border-line bg-white">
            {orders.data!.map(order => {
              const shop = order.shop as { name?: string } | { name?: string }[] | null
              const status = order.status as OrderStatus
              return (
                <li key={order.id}>
                  <Link href={`/dashboard/my-orders?order=${order.id}`} className="flex items-center gap-4 px-5 py-4 transition-colors hover:bg-subtle">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-medium text-ink">{order.listing_title}</span>
                      <span className="mt-0.5 block text-[13px] text-muted">{(Array.isArray(shop) ? shop[0]?.name : shop?.name) ?? 'Магазин'} · {formatRelativeTime(order.created_at)}</span>
                    </span>
                    <span className="hidden rounded-md px-2 py-0.5 text-xs font-medium sm:inline-flex" style={{ background: ORDER_STATUS_COLORS[status]?.bg, color: ORDER_STATUS_COLORS[status]?.text }}>
                      {ORDER_STATUS_LABELS[status] ?? order.status}
                    </span>
                    <span className="shrink-0 font-semibold text-ink">{formatPrice(order.total_amount)}</span>
                  </Link>
                </li>
              )
            })}
          </ul>
        )}
      </section>
    </div>
  )
}
