import { getNotificationFeed } from '@/lib/notifications'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { ArrowRight, Bell, ChevronRight, ClipboardList, Heart, MessageSquare, Package, Star } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { formatPrice, formatRelativeTime } from '@/lib/utils'
import { orderNumber } from '@/lib/order-display'
import type { OrderStatus } from '@/types'
import { DashboardHeader, StatCard } from '@/components/dashboard/PageHeader'
import { ButtonLink } from '@/components/ui/Button'
import { EmptyState } from '@/components/ui/States'
import { OrderStatusBadge } from '@/components/orders/OrderState'

export const dynamic = 'force-dynamic'

const ACTIVE: OrderStatus[] = ['new', 'accepted', 'processing', 'shipped']

type Action = { href: string; icon: typeof Bell; title: string; text: string }

export default async function AccountPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login?redirectTo=/account')

  const [profile, orders, activeOrders, requests, favorites, unread, completed] = await Promise.all([
    supabase.from('profiles').select('full_name').eq('id', user.id).maybeSingle(),
    supabase.from('orders').select('id, listing_title, total_amount, status, created_at, shop:shops(name)')
      .eq('buyer_id', user.id).order('created_at', { ascending: false }).limit(5),
    supabase.from('orders').select('id', { count: 'exact', head: true }).eq('buyer_id', user.id).in('status', ACTIVE),
    supabase.from('requests').select('id, title, status, created_at, offers:request_offers!request_offers_request_id_fkey(id, status)')
      .eq('buyer_id', user.id).eq('status', 'open').order('created_at', { ascending: false }),
    supabase.from('favorites').select('listing_id', { count: 'exact', head: true }).eq('user_id', user.id),
    getNotificationFeed(supabase, user.id),
    supabase.from('orders').select('id').eq('buyer_id', user.id).eq('status', 'completed'),
  ])
  const completedIds = (completed.data ?? []).map(o => o.id)
  const reviewed = completedIds.length
    ? (await supabase.from('reviews').select('order_id').in('order_id', completedIds)).data ?? []
    : []
  const toReview = completedIds.filter(id => !reviewed.some(r => r.order_id === id))

  const name = profile.data?.full_name?.trim().split(/\s+/)[0]
  const openRequests = (requests.data ?? []) as unknown as Array<{ id: string; title: string; created_at: string; offers: Array<{ id: string; status: string }> | null }>
  const withOffers = openRequests.filter(r => (r.offers ?? []).some(o => o.status === 'pending'))

  // Only things that really wait on the buyer, built from their own records.
  const actions: Action[] = []
  for (const request of withOffers) {
    const n = (request.offers ?? []).filter(o => o.status === 'pending').length
    actions.push({ href: `/requests/${request.id}`, icon: ClipboardList, title: `${n} ${n === 1 ? 'нова оферта' : 'нови оферти'} по заявка`, text: request.title })
  }
  if (toReview.length) {
    actions.push({ href: toReview.length === 1 ? `/dashboard/my-orders/${toReview[0]}/review` : '/account/reviews', icon: Star,
      title: toReview.length === 1 ? 'Остави отзив за завършена поръчка' : `${toReview.length} завършени поръчки без отзив`, text: 'Отзивите помагат на другите купувачи.' })
  }
  if (unread.count > 0) {
    actions.push({ href: '/account/notifications', icon: Bell, title: `${unread.count} известия за внимание`, text: 'Съобщения, плащания, поръчки и оферти.' })
  }

  return (
    <div className="max-w-6xl">
      <DashboardHeader
        title={name ? `Здравей, ${name}` : 'Моят профил'}
        description="Поръчки, заявки и съобщения на едно място."
        actions={<ButtonLink href="/requests/new" variant="accent" trailing={<ArrowRight size={16} aria-hidden="true" />}>Нова заявка</ButtonLink>}
      />

      <div className="mb-8 grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        <StatCard label="Поръчки в процес" value={activeOrders.count ?? 0} href="/dashboard/my-orders" />
        <StatCard label="Отворени заявки" value={openRequests.length} href="/account/requests" />
        <StatCard label="Любими" value={favorites.count ?? 0} href="/favorites" />
        <StatCard label="Непрочетени известия" value={unread.count} href="/account/notifications" />
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <section aria-labelledby="recent-orders" className="overflow-hidden rounded-xl border border-line bg-white">
          <div className="flex items-center justify-between border-b border-line px-5 py-4">
            <h2 id="recent-orders" className="font-semibold text-ink">Последни поръчки</h2>
            <Link href="/dashboard/my-orders?show=all" className="text-sm font-medium text-muted hover:text-ink">Всички →</Link>
          </div>
          {(orders.data?.length ?? 0) === 0 ? (
            <EmptyState className="m-5" icon={<Package size={20} aria-hidden="true" />} title="Още нямаш поръчки"
              description="Разгледай каталога или публикувай заявка за изработка по твоя идея."
              action={<ButtonLink href="/listings" variant="secondary">Към каталога</ButtonLink>} />
          ) : (
            <ul className="divide-y divide-line">
              {orders.data!.map(order => {
                const shop = order.shop as { name?: string } | { name?: string }[] | null
                return (
                  <li key={order.id}>
                    <Link href={`/dashboard/my-orders?order=${order.id}`} className="group flex items-center gap-4 px-5 py-4 transition-colors hover:bg-subtle">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium text-ink">{order.listing_title}</span>
                        <span className="mt-0.5 block text-xs text-muted"><span className="font-mono">{orderNumber(order.id)}</span> · {(Array.isArray(shop) ? shop[0]?.name : shop?.name) ?? 'Магазин'} · {formatRelativeTime(order.created_at)}</span>
                      </span>
                      <span className="hidden sm:inline-flex"><OrderStatusBadge status={order.status as OrderStatus} /></span>
                      <span className="shrink-0 font-medium text-ink tabular-nums">{formatPrice(order.total_amount)}</span>
                      <ChevronRight size={16} aria-hidden="true" className="shrink-0 text-muted group-hover:text-ink" />
                    </Link>
                  </li>
                )
              })}
            </ul>
          )}
        </section>

        <div className="space-y-6">
          <section aria-labelledby="todo" className="rounded-xl border border-line bg-white">
            <h2 id="todo" className="border-b border-line px-5 py-4 font-semibold text-ink">Чака теб</h2>
            {actions.length === 0 ? (
              <p className="px-5 py-6 text-sm text-muted">Нищо не чака действие от теб в момента.</p>
            ) : (
              <ul className="divide-y divide-line">
                {actions.map(action => (
                  <li key={action.href + action.title}>
                    <Link href={action.href} className="group flex items-start gap-3 px-5 py-4 transition-colors hover:bg-subtle">
                      <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-gold-soft text-gold"><action.icon size={16} aria-hidden="true" /></span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium text-ink">{action.title}</span>
                        <span className="mt-0.5 block truncate text-xs text-muted">{action.text}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="shortcuts" className="rounded-xl border border-line bg-white p-5">
            <h2 id="shortcuts" className="mb-3 font-semibold text-ink">Бързи връзки</h2>
            <ul className="grid grid-cols-2 gap-2 text-sm">
              {[
                { href: '/messages', icon: MessageSquare, label: 'Съобщения' },
                { href: '/favorites', icon: Heart, label: 'Любими' },
                { href: '/account/requests', icon: ClipboardList, label: 'Заявки и оферти' },
                { href: '/studio#projects', icon: ClipboardList, label: '3D проекти' },
                { href: '/account/growth', icon: Heart, label: 'Следвани' },
                { href: '/account/notifications', icon: Bell, label: 'Известия' },
              ].map(link => (
                <li key={link.href}>
                  <Link href={link.href} className="flex items-center gap-2 rounded-lg border border-line px-3 py-2.5 text-ink transition-colors hover:border-line-strong hover:bg-subtle">
                    <link.icon size={15} aria-hidden="true" className="text-muted" /> {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </div>
  )
}
