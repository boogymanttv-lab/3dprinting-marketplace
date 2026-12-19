import Link from 'next/link'
import { redirect } from 'next/navigation'
import { Check, Circle, Plus, ShoppingBag } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { readNotificationReceipts } from '@/lib/notifications'
import { shopTransition } from '@/lib/plans/transition'
import { monthlyConfirmedCardValue, relevantRequestCount } from '@/lib/seller-overview'
import { formatPrice, formatRelativeTime } from '@/lib/utils'
import type { OrderStatus } from '@/types'
import { OrderState } from '@/components/orders/OrderState'
import { OrderRefresh } from '@/components/orders/OrderRefresh'
import { OrderNotifications } from '@/components/orders/OrderNotifications'
import { DashboardHeader, StatCard } from '@/components/dashboard/PageHeader'
import { SellerCardPayments } from '@/components/dashboard/SellerCardPayments'
import { SellerStatusPanel } from '@/components/seller/SellerStatusPanel'
import { PlanTransitionCard } from '@/components/dashboard/PlanTransitionCard'
import { PlanNotifications, type PlanNotificationRow } from '@/components/dashboard/PlanNotifications'
import { ButtonLink } from '@/components/ui/Button'
import { EmptyState } from '@/components/ui/States'

export const dynamic = 'force-dynamic'

export default async function DashboardPage() {
  const db = await createClient()
  const { data: { user } } = await db.auth.getUser()
  if (!user) redirect('/login?redirectTo=/dashboard')
  const { data: shop } = await db.from('my_shop').select('*, plan:plans(*)').eq('owner_id', user.id).maybeSingle()
  if (!shop) redirect('/open-shop')

  const orderQuery = () => db.from('orders').select('*, buyer:profiles(full_name)').eq('shop_id', shop.id)
    .order('created_at', { ascending: false }).limit(6)
  const [recent, priority, listings, newOrders, monthly, requests, transition] = await Promise.all([
    orderQuery(), orderQuery().eq('status', 'new'),
    db.from('listings').select('*', { count: 'exact', head: true }).eq('shop_id', shop.id).eq('is_active', true).eq('is_request_order', false),
    db.from('orders').select('*', { count: 'exact', head: true }).eq('shop_id', shop.id).eq('status', 'new'),
    monthlyConfirmedCardValue(shop.id), relevantRequestCount(db, shop.id),
    shopTransition(createAdminClient(), shop.id),
  ])
  const admin = createAdminClient()
  const { data: notes } = await admin.from('plan_notifications').select('id, kind, payload, created_at')
    .eq('shop_id', shop.id).eq('user_id', user.id).order('created_at', { ascending: false }).limit(12)
  const receipts = await readNotificationReceipts(db, user.id, (notes ?? []).map(n => `plan-${n.id}`))
  const visibleNotes = (notes ?? []).filter(n => !receipts.states.get(`plan-${n.id}`)?.hidden).slice(0, 4)
  const max = transition ? transition.currentCap : shop.plan?.max_listings as number | null | undefined
  const items = [
    { label: 'Лого', ok: !!shop.logo_url, href: '/dashboard/settings' },
    { label: 'Описание', ok: !!shop.description?.trim(), href: '/dashboard/settings' },
    { label: 'Банер', ok: !!shop.banner_url, href: '/dashboard/settings' },
    { label: 'Град', ok: !!shop.city?.trim(), href: '/dashboard/settings' },
    { label: 'Телефон за контакт', ok: !!shop.phone?.trim(), href: '/dashboard/settings' },
    { label: 'Активна обява', ok: (listings.count ?? 0) > 0, href: '/dashboard/listings/new' },
  ]
  const done = items.filter(item => item.ok).length
  const orders = [...(priority.data ?? []), ...(recent.data ?? [])]
    .filter((order, index, all) => all.findIndex(o => o.id === order.id) === index).slice(0, 6)

  return <div className="max-w-6xl">
    <OrderRefresh />
    <DashboardHeader title="Общ преглед" description={shop.name}
      actions={<ButtonLink href="/dashboard/listings/new" variant="primary" leading={<Plus size={16} />}>Нова обява</ButtonLink>} />
    <SellerStatusPanel />
    <p className="mb-4 text-sm"><Link href="/dashboard/setup" className="font-medium text-ink underline underline-offset-2">Продължи настройката на магазина</Link></p>
    <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
      <StatCard label="Картов оборот този месец" value={monthly == null ? '—' : formatPrice(monthly)}
        hint="Потвърдени Live плащания преди такси и възстановявания" href="/dashboard/payments" />
      <StatCard label="Нови поръчки" value={newOrders.error ? '—' : newOrders.count ?? 0} href="/dashboard/orders?status=new" />
      <StatCard label="Активни обяви" value={listings.error ? '—' : `${listings.count ?? 0} / ${max == null ? 'без лимит' : max}`} href="/dashboard/listings" />
      <StatCard label="Нови релевантни заявки" value={requests ?? '—'} hint="По категории на активните обяви" href="/dashboard/requests" />
    </div>
    <div className="mb-6 grid gap-4 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
      <SellerCardPayments />
      <section className="rounded-xl border border-line bg-white p-5">
        <h2 className="font-semibold text-ink">Абонаментен план</h2>
        <p className="mt-1 text-sm text-muted">{shop.plan?.name ?? 'Free'} · {listings.count ?? '—'} / {max == null ? 'без лимит' : max} активни обяви</p>
        <p className="mt-1 text-xs text-muted">{shop.plan_expires_at ? `Валиден до ${new Intl.DateTimeFormat('bg-BG', { timeZone: 'Europe/Sofia' }).format(new Date(shop.plan_expires_at))}` : 'Текущи права според плана'}</p>
        <Link href="/dashboard/subscription" className="mt-3 inline-block text-sm font-medium text-ink underline underline-offset-4">Управление на плана</Link>
      </section>
    </div>
    <PlanTransitionCard planLabel={shop.plan?.name ?? 'Free'} transition={transition} />
    <PlanNotifications rows={visibleNotes as PlanNotificationRow[]} />
    <section className="mb-6 rounded-xl border border-line bg-white p-5" aria-labelledby="shop-readiness">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="shop-readiness" className="font-semibold text-ink">Подготви магазина си за продажби</h2>
        <span className="text-sm text-muted">{done} от {items.length} изпълнени</span>
      </div>
      {done < items.length && <>
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-sand" role="progressbar" aria-label="Подготовка на магазина"
          aria-valuemin={0} aria-valuemax={items.length} aria-valuenow={done}>
          <div className="h-full rounded-full bg-gold" style={{ width: `${done / items.length * 100}%` }} />
        </div>
        <ul className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
          {items.map(item => <li key={item.label} className="flex items-center gap-2">
            {item.ok ? <Check size={15} className="text-success" /> : <Circle size={15} className="text-muted" />}
            {item.ok ? <span className="text-muted">{item.label}</span> : <Link href={item.href} className="font-medium text-ink underline underline-offset-2">{item.label}</Link>}
          </li>)}
        </ul>
      </>}
      <p className="mt-3 text-xs text-muted">Картовите плащания са препоръчителни. Можеш да продаваш и с наложен платеж.</p>
    </section>
    <OrderNotifications db={db} userId={user.id} audience="seller" />
    <section aria-labelledby="latest-orders" className="mb-6">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 id="latest-orders" className="text-lg font-semibold text-ink">Последни поръчки</h2>
        <Link href="/dashboard/orders?status=all" className="text-sm font-medium text-muted hover:text-ink">Всички поръчки →</Link>
      </div>
      {recent.error || priority.error ? <p role="alert" className="text-sm text-muted">Поръчките не могат да бъдат заредени в момента.</p>
        : orders.length === 0 ? <EmptyState icon={<ShoppingBag size={20} />} title="Още няма поръчки"
          description="Новите поръчки ще се появят тук." />
        : <ul className="divide-y divide-line rounded-xl border border-line bg-white">
          {orders.map(order => <li key={order.id}>
            <Link href={`/dashboard/orders?order=${order.id}`} className="flex flex-wrap items-center justify-between gap-3 p-4 hover:bg-subtle">
              <div className="min-w-0 flex-1">
                <p className="font-medium text-ink">{order.listing_title} × {order.quantity}</p>
                <p className="text-xs text-muted">{order.buyer?.full_name ?? 'Клиент'} · {formatRelativeTime(order.created_at)}</p>
              </div>
              <OrderState status={order.status as OrderStatus} method={order.payment_method} intent={order.stripe_payment_intent_id} />
              <span className="font-semibold text-ink">{formatPrice(order.total_amount)}</span>
            </Link>
          </li>)}
        </ul>}
    </section>
  </div>
}
