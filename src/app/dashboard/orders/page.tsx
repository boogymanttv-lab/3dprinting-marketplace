import { OrderNotifications } from '@/components/orders/OrderNotifications'
import { orderUuid, orderNumber, paymentLabel } from '@/lib/order-display'
import { OrderStatusBadge, OrderTimeline } from '@/components/orders/OrderState'
import { OrderRefresh } from '@/components/orders/OrderRefresh'
import { OrderComplaintSection } from '@/components/complaints/OrderComplaintSection'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { notFound, redirect } from 'next/navigation'
import Link from 'next/link'
import { cn, formatPrice, formatRelativeTime, formatDate } from '@/lib/utils'
import { ORDER_STATUS_LABELS, type OrderStatus } from '@/types'
import { ArrowLeft, ChevronRight, Inbox, MapPin, Phone, Truck, User } from 'lucide-react'
import { OrderActions } from './OrderActions'
import { DashboardHeader } from '@/components/dashboard/PageHeader'
import { EmptyState } from '@/components/ui/States'

export const dynamic = 'force-dynamic'

const TABS: { key: string; label: string }[] = [
  { key: 'open', label: 'За обработка' },
  { key: 'new', label: ORDER_STATUS_LABELS.new },
  { key: 'accepted', label: ORDER_STATUS_LABELS.accepted },
  { key: 'processing', label: ORDER_STATUS_LABELS.processing },
  { key: 'shipped', label: ORDER_STATUS_LABELS.shipped },
  { key: 'completed', label: ORDER_STATUS_LABELS.completed },
  { key: 'cancelled', label: ORDER_STATUS_LABELS.cancelled },
  { key: 'all', label: 'Всички' },
]
const OPEN = ['new', 'accepted', 'processing', 'shipped']
const COURIERS: Record<string, string> = { econt: 'Еконт', speedy: 'Speedy', pigeon: 'Pigeon Express' }

type Item = { id: string; listing_title: string; quantity: number; listing_price: number }
type Order = {
  id: string; status: string; created_at: string; listing_title: string; quantity: number; total_amount: number
  payment_method: string; stripe_payment_intent_id: string | null; tracking_number: string | null; buyer_phone: string | null
  shipping_address: Record<string, string> | null; buyer: { full_name: string | null; email: string | null } | null
  items: Item[] | null
}

interface Props { searchParams: Promise<{ status?: string; order?: string; q?: string }> }

export default async function OrdersPage({ searchParams }: Props) {
  const { status: rawStatus, order: selected, q: rawQ } = await searchParams
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login?redirectTo=/dashboard/orders')

  const { data: shop } = await supabase.from('my_shop').select('id, name').eq('owner_id', user.id).maybeSingle()
  if (!shop) redirect('/open-shop')

  // Buyer contact needs the admin client (profiles columns are not granted to other users); scoped to this shop.
  const { data, error } = await createAdminClient()
    .from('orders')
    .select('*, buyer:profiles(full_name, email), items:order_items(*)')
    .eq('shop_id', shop.id)
    .order('created_at', { ascending: false })
  const orders = (data ?? []) as unknown as Order[]

  if (typeof selected === 'string') {
    if (!orderUuid.test(selected)) notFound()
    const order = orders.find(o => o.id === selected)
    if (!order) notFound()
    return <OrderDetail order={order} />
  }

  const counts: Record<string, number> = { all: orders.length, open: 0 }
  for (const order of orders) {
    counts[order.status] = (counts[order.status] ?? 0) + 1
    if (OPEN.includes(order.status)) counts.open += 1
  }
  const status = TABS.some(tab => tab.key === rawStatus) ? rawStatus! : (counts.open > 0 ? 'open' : 'all')
  const q = (typeof rawQ === 'string' ? rawQ : '').trim().slice(0, 80).toLocaleLowerCase('bg')
  const visible = orders.filter(order =>
    (status === 'all' || (status === 'open' ? OPEN.includes(order.status) : order.status === status)) &&
    (!q || [order.id, order.listing_title, order.buyer?.full_name ?? '', ...(order.items ?? []).map(i => i.listing_title)]
      .some(text => text.toLocaleLowerCase('bg').includes(q.replace(/^#/, '')))))
  const tabHref = (key: string) => `/dashboard/orders?status=${key}${q ? `&q=${encodeURIComponent(q)}` : ''}`
  const revenue = orders.filter(o => o.status === 'completed').reduce((sum, o) => sum + Number(o.total_amount), 0)

  return (
    <div className="max-w-6xl">
      <OrderRefresh />
      <DashboardHeader title="Поръчки" description={`${shop.name} · ${counts.open} за обработка`} />
      <OrderNotifications db={supabase} userId={user.id} audience="seller" />

      <dl className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { label: 'Нови, чакат приемане', value: counts.new ?? 0 },
          { label: 'В изработка', value: (counts.accepted ?? 0) + (counts.processing ?? 0) },
          { label: 'Изпратени', value: counts.shipped ?? 0 },
          { label: 'Оборот от завършени', value: formatPrice(revenue) },
        ].map(stat => (
          <div key={stat.label} className="rounded-xl border border-line bg-white px-4 py-3">
            <dt className="text-xs text-muted">{stat.label}</dt>
            <dd className="mt-1 text-xl font-semibold text-ink tabular-nums">{stat.value}</dd>
          </div>
        ))}
      </dl>

      {error ? (
        <div role="alert" className="rounded-xl border border-danger/20 bg-danger-soft p-6 text-sm text-danger">Поръчките не можаха да се заредят. Опресни страницата.</div>
      ) : orders.length === 0 ? (
        <EmptyState icon={<Inbox size={20} aria-hidden="true" />} title="Още нямаш поръчки"
          description="Когато купувач поръча от твоите обяви или приеме твоя оферта, поръчката ще се появи тук." />
      ) : (
        <section aria-label="Списък с поръчки" className="overflow-hidden rounded-xl border border-line bg-white">
          <div className="flex flex-col gap-3 border-b border-line p-3 2xl:flex-row 2xl:items-center 2xl:justify-between">
            <nav aria-label="Филтър по статус" className="-mx-1 flex gap-1 overflow-x-auto px-1">
              {TABS.map(tab => (
                <Link key={tab.key} href={tabHref(tab.key)} aria-current={status === tab.key ? 'page' : undefined}
                  className={cn('inline-flex h-9 shrink-0 items-center gap-2 rounded-lg px-3 text-sm transition-colors',
                    status === tab.key ? 'bg-ink text-white' : 'text-muted hover:bg-subtle hover:text-ink')}>
                  {tab.label}
                  <span className={cn('rounded px-1.5 text-xs tabular-nums', status === tab.key ? 'bg-white/15' : 'bg-subtle')}>{counts[tab.key] ?? 0}</span>
                </Link>
              ))}
            </nav>
            <form method="get" action="/dashboard/orders" role="search" className="sm:max-w-xs 2xl:w-64">
              <input type="hidden" name="status" value={status} />
              <label htmlFor="order-search" className="sr-only">Търси поръчка</label>
              <input id="order-search" name="q" defaultValue={rawQ ?? ''} placeholder="№, артикул или купувач"
                className="h-9 w-full rounded-lg border border-line-strong bg-white px-3 text-sm text-ink placeholder:text-muted focus:border-ink focus:ring-4 focus:ring-gold/15 focus:outline-none" />
            </form>
          </div>

          {visible.length === 0 ? (
            <p className="px-6 py-12 text-center text-sm text-muted">Няма поръчки по тези условия.</p>
          ) : (
            <>
              <table className="hidden w-full text-sm md:table">
                <thead className="border-b border-line bg-subtle text-left text-xs text-muted">
                  <tr>
                    <th scope="col" className="px-4 py-3 font-medium">Поръчка</th>
                    <th scope="col" className="px-4 py-3 font-medium">Купувач</th>
                    <th scope="col" className="px-4 py-3 font-medium">Статус</th>
                    <th scope="col" className="px-4 py-3 font-medium">Плащане</th>
                    <th scope="col" className="px-4 py-3 text-right font-medium">Сума</th>
                    <th scope="col" className="px-4 py-3 font-medium">Дата</th>
                    <th scope="col" className="px-4 py-3"><span className="sr-only">Отвори</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {visible.map(order => (
                    <tr key={order.id} className="hover:bg-subtle/60">
                      <td className="px-4 py-3">
                        <Link href={`/dashboard/orders?order=${order.id}`} className="font-medium text-ink hover:underline">
                          {(order.items?.length ?? 0) > 1 ? `${order.items!.length} артикула` : order.listing_title}
                        </Link>
                        <p className="font-mono text-xs text-muted">{orderNumber(order.id)}</p>
                      </td>
                      <td className="px-4 py-3 text-muted">{order.buyer?.full_name ?? 'Купувач'}</td>
                      <td className="px-4 py-3"><OrderStatusBadge status={order.status as OrderStatus} /></td>
                      <td className="px-4 py-3 text-xs text-muted">{paymentLabel(order.payment_method, order.stripe_payment_intent_id)}</td>
                      <td className="px-4 py-3 text-right font-medium text-ink tabular-nums">{formatPrice(order.total_amount)}</td>
                      <td className="px-4 py-3 whitespace-nowrap text-muted">{formatRelativeTime(order.created_at)}</td>
                      <td className="px-4 py-3 text-right">
                        <Link href={`/dashboard/orders?order=${order.id}`} className="inline-flex size-8 items-center justify-center rounded-lg text-muted hover:bg-sand hover:text-ink" aria-label={`Отвори поръчка ${orderNumber(order.id)}`}>
                          <ChevronRight size={16} aria-hidden="true" />
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <ul className="divide-y divide-line md:hidden">
                {visible.map(order => (
                  <li key={order.id}>
                    <Link href={`/dashboard/orders?order=${order.id}`} className="flex items-start gap-3 p-4">
                      <span className="min-w-0 flex-1">
                        <span className="line-clamp-1 font-medium text-ink">{(order.items?.length ?? 0) > 1 ? `${order.items!.length} артикула` : order.listing_title}</span>
                        <span className="mt-0.5 block text-xs text-muted"><span className="font-mono">{orderNumber(order.id)}</span> · {order.buyer?.full_name ?? 'Купувач'} · {formatRelativeTime(order.created_at)}</span>
                        <span className="mt-2 block"><OrderStatusBadge status={order.status as OrderStatus} /></span>
                      </span>
                      <span className="shrink-0 font-medium text-ink tabular-nums">{formatPrice(order.total_amount)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}
    </div>
  )
}

function OrderDetail({ order }: { order: Order }) {
  const shipping = order.shipping_address
  const status = order.status as OrderStatus
  const items: Item[] = order.items && order.items.length > 0
    ? order.items
    : [{ id: order.id, listing_title: order.listing_title, quantity: order.quantity, listing_price: Number(order.total_amount) / Math.max(1, order.quantity) }]

  return (
    <div className="max-w-6xl">
      <OrderRefresh />
      <Link href="/dashboard/orders" className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink">
        <ArrowLeft size={15} aria-hidden="true" /> Всички поръчки
      </Link>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-ink md:text-[28px]">Поръчка <span className="font-mono">{orderNumber(order.id)}</span></h1>
          <p className="mt-1 text-sm text-muted">Получена {formatDate(order.created_at)} · {formatRelativeTime(order.created_at)}</p>
        </div>
        <OrderStatusBadge status={status} />
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="space-y-6">
          <section aria-labelledby="progress" className="rounded-xl border border-line bg-white p-5">
            <h2 id="progress" className="mb-5 text-sm font-medium text-ink">Етап</h2>
            <OrderTimeline status={status} />
            <OrderComplaintSection orderId={order.id} party="seller" />
          </section>

          <section aria-labelledby="items" className="overflow-hidden rounded-xl border border-line bg-white">
            <h2 id="items" className="border-b border-line px-5 py-3 text-sm font-medium text-ink">Артикули</h2>
            <table className="w-full text-sm">
              <thead className="sr-only"><tr><th>Артикул</th><th>Брой</th><th>Сума</th></tr></thead>
              <tbody className="divide-y divide-line">
                {items.map(item => (
                  <tr key={item.id}>
                    <td className="px-5 py-3 text-ink">{item.listing_title}</td>
                    <td className="px-5 py-3 text-right text-muted tabular-nums">× {item.quantity}</td>
                    <td className="px-5 py-3 text-right text-ink tabular-nums">{formatPrice(Number(item.listing_price) * item.quantity)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t border-line bg-subtle">
                <tr>
                  <td className="px-5 py-3 text-muted" colSpan={2}>Общо</td>
                  <td className="px-5 py-3 text-right text-base font-semibold text-ink tabular-nums">{formatPrice(order.total_amount)}</td>
                </tr>
              </tfoot>
            </table>
          </section>

          <section aria-labelledby="delivery" className="rounded-xl border border-line bg-white p-5">
            <h2 id="delivery" className="mb-3 flex items-center gap-2 text-sm font-medium text-ink"><Truck size={16} aria-hidden="true" /> Доставка</h2>
            {shipping?.delivery_type === 'in_person' ? (
              <p className="text-sm text-muted">Лично предаване</p>
            ) : shipping ? (
              <p className="flex items-start gap-2 text-sm text-muted">
                <MapPin size={15} aria-hidden="true" className="mt-0.5 shrink-0" />
                <span>{shipping.courier ? `${COURIERS[shipping.courier] ?? shipping.courier} · ` : ''}{shipping.delivery_type === 'office' ? 'До офис' : 'До адрес'}: {shipping.address}</span>
              </p>
            ) : <p className="text-sm text-muted">Няма въведени данни за доставка.</p>}
            {order.tracking_number && (
              <p className="mt-3 text-sm text-muted">Товарителница: <span className="font-mono font-medium text-ink">{order.tracking_number}</span></p>
            )}
          </section>
        </div>

        <aside className="space-y-4">
          {OPEN.includes(order.status) && order.status !== 'completed' && (
            <section aria-labelledby="next" className="rounded-xl border border-gold/30 bg-gold-soft/40 p-5">
              <h2 id="next" className="text-sm font-medium text-ink">Следваща стъпка</h2>
              <p className="mt-1 mb-4 text-sm text-muted">Текущ статус: {ORDER_STATUS_LABELS[status]}.</p>
              <OrderActions orderId={order.id} status={status} />
            </section>
          )}

          <section aria-labelledby="buyer" className="rounded-xl border border-line bg-white p-5">
            <h2 id="buyer" className="flex items-center gap-2 text-sm font-medium text-ink"><User size={16} aria-hidden="true" /> Купувач</h2>
            <p className="mt-2 font-medium text-ink">{order.buyer?.full_name ?? 'Купувач'}</p>
            {order.buyer?.email && <p className="text-sm break-all text-muted">{order.buyer.email}</p>}
            {order.buyer_phone && (
              <a href={`tel:${order.buyer_phone}`} className="mt-2 inline-flex items-center gap-1.5 text-sm font-medium text-ink hover:underline">
                <Phone size={14} aria-hidden="true" /> {order.buyer_phone}
              </a>
            )}
          </section>

          <section aria-labelledby="payment" className="rounded-xl border border-line bg-white p-5">
            <h2 id="payment" className="text-sm font-medium text-ink">Плащане</h2>
            <p className="mt-2 text-2xl font-semibold text-ink tabular-nums">{formatPrice(order.total_amount)}</p>
            <p className="mt-1 text-sm text-muted">{paymentLabel(order.payment_method, order.stripe_payment_intent_id)}</p>
          </section>
        </aside>
      </div>
    </div>
  )
}
