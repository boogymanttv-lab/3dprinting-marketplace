import { OrderNotifications } from '@/components/orders/OrderNotifications'
import { OrderState } from '@/components/orders/OrderState'
import { OrderRefresh } from '@/components/orders/OrderRefresh'
import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import Link from 'next/link'
import { formatPrice, formatRelativeTime } from '@/lib/utils'
import { type OrderStatus } from '@/types'
import { Plus, ShoppingBag } from 'lucide-react'
import { OrderActions } from './orders/OrderActions'
import { DashboardHeader, StatCard } from '@/components/dashboard/PageHeader'
import { ButtonLink } from '@/components/ui/Button'
import { EmptyState } from '@/components/ui/States'

export const dynamic = 'force-dynamic'

export default async function DashboardPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login?redirectTo=/dashboard')

  const { data: shop } = await supabase
    .from('shops')
    .select('*, plan:plans(*)')
    .eq('owner_id', user.id)
    .maybeSingle()

  if (!shop) redirect('/open-shop')

  const [{ data: orders }, { count: listingCount }, { count: newOrderCount }, { data: offers }, { data: openRequests }] = await Promise.all([
    supabase
      .from('orders')
      .select('*, buyer:profiles(full_name)')
      .eq('shop_id', shop.id)
      .order('created_at', { ascending: false })
      .limit(8),
    supabase
      .from('listings')
      .select('*', { count: 'exact', head: true })
      .eq('shop_id', shop.id)
      .eq('is_active', true)
      .eq('is_request_order', false),
    supabase
      .from('orders')
      .select('*', { count: 'exact', head: true })
      .eq('shop_id', shop.id)
      .eq('status', 'new'),
    supabase.from('request_offers').select('request_id').eq('shop_id', shop.id),
    supabase.from('requests').select('id').eq('status', 'open').limit(200),
  ])

  const offered = new Set((offers ?? []).map(offer => offer.request_id))
  const awaitingOffer = (openRequests ?? []).filter(request => !offered.has(request.id)).length
  const maxListings = shop.plan?.max_listings as number | null | undefined

  return (
    <div className="max-w-6xl">
      <OrderRefresh />
      <DashboardHeader
        title={`Добре дошъл, ${shop.name}`}
        description="Обобщение на магазина: обяви, поръчки и заявки, които чакат оферта."
        actions={<ButtonLink href="/dashboard/listings/new" variant="primary" leading={<Plus size={15} aria-hidden="true" />}>Нова обява</ButtonLink>}
      />

      <div className="mb-8 grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        <StatCard label="Активни обяви" value={`${listingCount ?? 0}${maxListings ? ` / ${maxListings}` : ''}`} href="/dashboard/listings"
          hint={maxListings ? `Лимит на план ${shop.plan?.name ?? 'Free'}` : undefined} />
        <StatCard label="Нови поръчки" value={newOrderCount ?? 0} href="/dashboard/orders" />
        <StatCard label="Заявки без твоя оферта" value={awaitingOffer} href="/dashboard/requests" />
        <StatCard label="Рейтинг" value={shop.rating > 0 ? shop.rating.toFixed(1) : '—'} href="/dashboard/reviews"
          hint={shop.review_count ? `${shop.review_count} ${shop.review_count === 1 ? 'отзив' : 'отзива'}` : 'Още няма отзиви'} />
      </div>

      {maxListings ? (
        <div className="mb-8 rounded-xl border border-line bg-white p-5">
          <div className="mb-2 flex items-center justify-between text-sm">
            <span className="font-medium text-ink">Използвани обяви</span>
            <span className="text-muted">{listingCount ?? 0} от {maxListings}</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-sand" role="progressbar" aria-label="Използвани обяви"
            aria-valuemin={0} aria-valuemax={maxListings} aria-valuenow={listingCount ?? 0}>
            <div className="h-full rounded-full bg-gold" style={{ width: `${Math.min(100, ((listingCount ?? 0) / maxListings) * 100)}%` }} />
          </div>
          <p className="mt-3 text-[13px] text-muted">Повече обяви и функции: <Link href="/plans" className="font-medium text-ink underline-offset-4 hover:underline">Абонамент</Link></p>
        </div>
      ) : null}

      <OrderNotifications db={supabase} userId={user.id} audience="seller" />

      <section aria-labelledby="latest-orders">
        <div className="mb-4 flex items-center justify-between">
          <h2 id="latest-orders" className="text-lg font-semibold text-ink">Последни поръчки</h2>
          <Link href="/dashboard/orders" className="text-sm font-medium text-muted hover:text-ink">Всички поръчки →</Link>
        </div>

        {(orders?.length ?? 0) === 0 ? (
          <EmptyState icon={<ShoppingBag size={20} aria-hidden="true" />} title="Още нямаш поръчки"
            description="Поръчките от каталога и приетите оферти по заявки ще се появят тук."
            action={<ButtonLink href="/dashboard/requests" variant="secondary">Виж отворените заявки</ButtonLink>} />
        ) : (
          <ul className="space-y-3">
            {orders!.map(order => (
              <li key={order.id} className="flex flex-col gap-3 rounded-xl border border-line bg-white p-4 sm:flex-row sm:items-center sm:gap-4">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[15px] font-medium text-ink">{order.listing_title} × {order.quantity}</p>
                  <p className="mt-0.5 text-[13px] text-muted">
                    {order.buyer?.full_name ?? 'Клиент'} · {formatRelativeTime(order.created_at)}
                  </p>
                </div>
                <p className="shrink-0 font-semibold text-ink">{formatPrice(order.total_amount)}</p>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <OrderState status={order.status as OrderStatus} method={order.payment_method} intent={order.stripe_payment_intent_id} />
                  <OrderActions orderId={order.id} status={order.status as OrderStatus} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
