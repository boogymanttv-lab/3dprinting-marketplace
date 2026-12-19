import { RepeatListingLink } from '@/components/growth/RepeatListingLink'
import { OrderNotifications } from '@/components/orders/OrderNotifications'
import { cardSessionId, orderUuid, orderNumber, paymentLabel } from '@/lib/order-display'
import { OrderStatusBadge, OrderTimeline } from '@/components/orders/OrderState'
import { OrderRefresh } from '@/components/orders/OrderRefresh'
import { ProductionTimeline } from '@/components/manufacturing/ProductionTimeline'
import { createClient } from '@/lib/supabase/server'
import { notFound, redirect } from 'next/navigation'
import Link from 'next/link'
import { ProductImage } from '@/components/listings/ProductImage'
import { cn, formatPrice, formatDate, formatRelativeTime } from '@/lib/utils'
import type { OrderStatus } from '@/types'
import { ArrowLeft, CheckCircle2, ChevronRight, ExternalLink, ImageOff, MapPin, Package, Star, Store, Truck } from 'lucide-react'
import { DashboardHeader } from '@/components/dashboard/PageHeader'
import { WithdrawalSection } from '@/components/legal/WithdrawalSection'
import { OrderComplaintSection } from '@/components/complaints/OrderComplaintSection'
import { ButtonLink } from '@/components/ui/Button'
import { EmptyState } from '@/components/ui/States'

export const dynamic = 'force-dynamic'

const COURIER_TRACK: Record<string, string> = {
  econt: 'https://www.econt.com/services/track-shipment.html',
  speedy: 'https://www.speedy.bg/bg/track-shipment/',
  pigeon: 'https://www.pigeon.bg/',
}

const COURIER_LABELS: Record<string, string> = {
  econt: 'Еконт',
  speedy: 'Speedy',
  pigeon: 'Pigeon Express',
}

const FILTERS = [
  { key: 'active', label: 'Активни', match: (s: string) => !['completed', 'cancelled'].includes(s) },
  { key: 'completed', label: 'Завършени', match: (s: string) => s === 'completed' },
  { key: 'cancelled', label: 'Отменени', match: (s: string) => s === 'cancelled' },
  { key: 'all', label: 'Всички', match: () => true },
] as const

type Item = { id: string; listing_id?: string | null; listing_title: string; quantity: number; unit_price?: number | null }
type Order = {
  id: string; listing_id?: string | null; status: string; created_at: string; updated_at?: string | null
  listing_title: string; listing_image: string | null; quantity: number; total_amount: number
  payment_method: string; stripe_payment_intent_id: string | null; tracking_number: string | null
  shipping_address: Record<string, string> | null
  shop: { id: string; name: string; slug: string; city: string | null } | null
  items: Item[] | null
}

interface Props { searchParams: Promise<{ success?: string; processing?: string; session_id?: string; order?: string; show?: string }> }

export default async function MyOrdersPage({ searchParams }: Props) {
  const { success, processing, session_id: session, order: selected, show } = await searchParams
  if (processing === '1' && typeof session === 'string' && cardSessionId.test(session)) {
    redirect('/dashboard/my-orders/payment?session_id=' + session)
  }
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login?redirectTo=/dashboard/my-orders')

  const { data, error } = await supabase
    .from('orders')
    .select('*, shop:shops(id, name, slug, city), items:order_items(*)')
    .eq('buyer_id', user.id)
    .order('created_at', { ascending: false })
  const orders = (data ?? []) as unknown as Order[]

  const completedIds = orders.filter(o => o.status === 'completed').map(o => o.id)
  const { data: existingReviews } = completedIds.length > 0
    ? await supabase.from('reviews').select('order_id').in('order_id', completedIds)
    : { data: [] }
  const reviewed = new Set((existingReviews ?? []).map(r => r.order_id))

  // Detail view
  if (typeof selected === 'string') {
    if (!orderUuid.test(selected)) notFound()
    const order = orders.find(o => o.id === selected)
    if (!order) notFound()
    // Opening the order marks its status notifications as read (RLS: own rows, read_at only).
    await supabase.from('order_status_notifications').update({ read_at: new Date().toISOString() }).eq('order_id', order.id).eq('recipient_id', user.id).is('read_at', null)
    return <OrderDetail order={order} reviewed={reviewed.has(order.id)} />
  }

  const counts = Object.fromEntries(FILTERS.map(f => [f.key, orders.filter(o => f.match(o.status)).length])) as Record<string, number>
  const defaultFilter = counts.active > 0 ? 'active' : 'all'
  const filter = FILTERS.find(f => f.key === show) ?? FILTERS.find(f => f.key === defaultFilter)!
  const visible = orders.filter(o => filter.match(o.status))
  const spent = orders.filter(o => o.status === 'completed').reduce((sum, o) => sum + Number(o.total_amount), 0)

  return (
    <div className="max-w-5xl">
      <OrderRefresh />
      <DashboardHeader
        title="Моите поръчки"
        description={orders.length > 0 ? `${orders.length} поръчки · ${counts.active} в процес` : 'Поръчките, които правиш, се появяват тук.'}
        actions={<ButtonLink href="/listings" variant="secondary">Към каталога</ButtonLink>}
      />

      <OrderNotifications db={supabase} userId={user.id} audience="buyer" />
      {success === '1' && processing !== '1' && (
        <div role="status" className="mb-6 flex items-start gap-3 rounded-lg border border-success/20 bg-success-soft px-4 py-3 text-sm text-success">
          <CheckCircle2 size={18} aria-hidden="true" className="mt-0.5 shrink-0" />
          Поръчката е записана. Тук можеш да проследиш обработката ѝ.
        </div>
      )}

      {error ? (
        <div role="alert" className="rounded-xl border border-danger/20 bg-danger-soft p-6 text-sm text-danger">
          Поръчките не можаха да се заредят. Опресни страницата след малко.
        </div>
      ) : orders.length === 0 ? (
        <EmptyState
          icon={<Package size={20} aria-hidden="true" />}
          title="Още нямаш поръчки"
          description="Разгледай каталога или публикувай заявка за изработка — поръчките ти ще се появят тук."
          action={<ButtonLink href="/listings" variant="accent">Разгледай каталога</ButtonLink>}
        />
      ) : (
        <>
          <dl className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Summary label="В процес" value={counts.active} />
            <Summary label="Завършени" value={counts.completed} />
            <Summary label="Платено за завършени" value={formatPrice(spent)} className="col-span-2 sm:col-span-1" />
          </dl>

          <section aria-label="Поръчки" className="overflow-hidden rounded-xl border border-line bg-white">
            <nav aria-label="Филтър по статус" className="flex gap-1 overflow-x-auto border-b border-line p-3">
              {FILTERS.map(f => (
                <Link key={f.key} href={`/dashboard/my-orders?show=${f.key}`} aria-current={filter.key === f.key ? 'page' : undefined}
                  className={cn('inline-flex h-9 shrink-0 items-center gap-2 rounded-lg px-3 text-sm transition-colors',
                    filter.key === f.key ? 'bg-ink text-white' : 'text-muted hover:bg-subtle hover:text-ink')}>
                  {f.label}
                  <span className={cn('rounded px-1.5 text-xs tabular-nums', filter.key === f.key ? 'bg-white/15' : 'bg-subtle')}>{counts[f.key]}</span>
                </Link>
              ))}
            </nav>

            {visible.length === 0 ? (
              <p className="px-6 py-12 text-center text-sm text-muted">Няма поръчки в тази група.</p>
            ) : (
              <ul className="divide-y divide-line">
                {visible.map(order => {
                  const items = order.items ?? []
                  return (
                    <li key={order.id}>
                      <Link href={`/dashboard/my-orders?order=${order.id}`} className="group flex items-center gap-4 p-4 transition-colors hover:bg-subtle sm:px-5">
                        <Thumb src={order.listing_image} />
                        <div className="min-w-0 flex-1">
                          <p className="line-clamp-1 font-medium text-ink">{items.length > 1 ? `${items.length} артикула от ${order.shop?.name ?? 'магазин'}` : order.listing_title}</p>
                          <p className="mt-0.5 text-xs text-muted">
                            <span className="font-mono">{orderNumber(order.id)}</span> · {formatDate(order.created_at)} · {order.shop?.name ?? 'Магазин'}
                          </p>
                          <div className="mt-2 sm:hidden"><OrderStatusBadge status={order.status as OrderStatus} /></div>
                        </div>
                        <div className="hidden w-32 sm:block"><OrderStatusBadge status={order.status as OrderStatus} /></div>
                        <p className="w-24 shrink-0 text-right font-medium text-ink tabular-nums">{formatPrice(order.total_amount)}</p>
                        <ChevronRight size={16} aria-hidden="true" className="shrink-0 text-muted group-hover:text-ink" />
                      </Link>
                    </li>
                  )
                })}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  )
}

function Summary({ label, value, className }: { label: string; value: React.ReactNode; className?: string }) {
  return (
    <div className={cn('rounded-xl border border-line bg-white px-4 py-3', className)}>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="mt-1 text-xl font-semibold text-ink tabular-nums">{value}</dd>
    </div>
  )
}

function Thumb({ src, size = 'md' }: { src: string | null; size?: 'md' | 'lg' }) {
  return (
    <span className={cn('relative flex shrink-0 items-center justify-center overflow-hidden rounded-lg border border-line bg-sand text-muted', size === 'lg' ? 'size-16' : 'size-12')}>
      {src ? <ProductImage src={src} alt="" sizes="64px" thumbnail={64} className="object-cover" /> : <ImageOff size={16} aria-hidden="true" />}
    </span>
  )
}

async function OrderDetail({ order, reviewed }: { order: Order; reviewed: boolean }) {
  const client = await createClient()
  const candidates = [...new Set((order.items?.length ? order.items.map(i => i.listing_id) : [order.listing_id]).filter((id): id is string => !!id))]
  const { data: available } = order.status === 'completed' && candidates.length ? await client.from('listings').select('id,title').in('id', candidates).eq('is_active',true).gt('quantity',0) : { data: [] }
  const shipping = order.shipping_address
  const courierKey = shipping?.courier
  const trackUrl = courierKey ? COURIER_TRACK[courierKey] : null
  const items: Item[] = order.items && order.items.length > 0
    ? order.items
    : [{ id: order.id, listing_title: order.listing_title, quantity: order.quantity }]
  const status = order.status as OrderStatus

  return (
    <div className="max-w-5xl">
      <OrderRefresh />
      <Link href="/dashboard/my-orders" className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink">
        <ArrowLeft size={15} aria-hidden="true" /> Всички поръчки
      </Link>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-ink md:text-[28px]">Поръчка <span className="font-mono">{orderNumber(order.id)}</span></h1>
          <p className="mt-1 text-sm text-muted">Направена {formatDate(order.created_at)} · {formatRelativeTime(order.created_at)}</p>
        </div>
        <OrderStatusBadge status={status} />
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="space-y-6">
          {!!available?.length && <section className="space-y-2 rounded-xl border border-line p-4"><h2 className="font-semibold">Поръчай отново</h2>
            <p className="text-sm text-muted">Провери актуалната цена и наличност преди нова поръчка.</p>
            {available.map(l => <div key={l.id}><RepeatListingLink id={l.id} title={l.title} /></div>)}</section>}
          <section aria-labelledby="progress-title" className="rounded-xl border border-line bg-white p-5">
            <h2 id="progress-title" className="mb-5 text-sm font-medium text-ink">Етап</h2>
            <OrderTimeline status={status} />
            <ProductionTimeline orderId={order.id} />
            <WithdrawalSection orderId={order.id} />
            <OrderComplaintSection orderId={order.id} party="buyer" />
          </section>

          <section aria-labelledby="items-title" className="overflow-hidden rounded-xl border border-line bg-white">
            <h2 id="items-title" className="border-b border-line px-5 py-3 text-sm font-medium text-ink">Артикули</h2>
            <ul className="divide-y divide-line">
              {items.map((item, index) => (
                <li key={item.id} className="flex items-center gap-4 px-5 py-4">
                  {index === 0 ? <Thumb src={order.listing_image} /> : <Thumb src={null} />}
                  <p className="min-w-0 flex-1 text-sm text-ink">{item.listing_title}</p>
                  <p className="text-sm text-muted tabular-nums">× {item.quantity}</p>
                </li>
              ))}
            </ul>
            <div className="flex items-center justify-between border-t border-line bg-subtle px-5 py-3 text-sm">
              <span className="text-muted">Общо</span>
              <span className="text-base font-semibold text-ink tabular-nums">{formatPrice(order.total_amount)}</span>
            </div>
          </section>

          {(shipping || order.tracking_number) && (
            <section aria-labelledby="delivery-title" className="rounded-xl border border-line bg-white p-5">
              <h2 id="delivery-title" className="mb-3 flex items-center gap-2 text-sm font-medium text-ink"><Truck size={16} aria-hidden="true" /> Доставка</h2>
              {shipping?.delivery_type === 'in_person' ? (
                <p className="text-sm text-muted">Лично предаване — уговорете се с магазина.</p>
              ) : shipping ? (
                <p className="flex items-start gap-2 text-sm text-muted">
                  <MapPin size={15} aria-hidden="true" className="mt-0.5 shrink-0" />
                  <span>{courierKey ? `${COURIER_LABELS[courierKey] ?? courierKey} · ` : ''}{shipping.delivery_type === 'office' ? 'До офис' : 'До адрес'}: {shipping.address}</span>
                </p>
              ) : null}
              {order.tracking_number && (
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-subtle px-4 py-3">
                  <div>
                    <p className="text-xs text-muted">Товарителница{courierKey ? ` — ${COURIER_LABELS[courierKey] ?? courierKey}` : ''}</p>
                    <p className="mt-0.5 font-mono text-sm font-medium text-ink">{order.tracking_number}</p>
                  </div>
                  {trackUrl && (
                    <a href={trackUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-sm font-medium text-gold hover:underline">
                      Проследи <ExternalLink size={13} aria-hidden="true" />
                    </a>
                  )}
                </div>
              )}
            </section>
          )}
        </div>

        <aside className="space-y-4">
          <section aria-labelledby="payment-title" className="rounded-xl border border-line bg-white p-5">
            <h2 id="payment-title" className="text-sm font-medium text-ink">Плащане</h2>
            <p className="mt-2 text-2xl font-semibold text-ink tabular-nums">{formatPrice(order.total_amount)}</p>
            <p className="mt-1 text-sm text-muted">{paymentLabel(order.payment_method, order.stripe_payment_intent_id)}</p>
          </section>

          {order.shop && (
            <section aria-labelledby="shop-title" className="rounded-xl border border-line bg-white p-5">
              <h2 id="shop-title" className="flex items-center gap-2 text-sm font-medium text-ink"><Store size={16} aria-hidden="true" /> Магазин</h2>
              <p className="mt-2 font-medium text-ink">{order.shop.name}</p>
              {order.shop.city && <p className="text-sm text-muted">{order.shop.city}</p>}
              <div className="mt-4 flex flex-col gap-2">
                <ButtonLink href={`/stores/${order.shop.slug}`} variant="secondary" size="sm">Профил на магазина</ButtonLink>
                <ButtonLink href="/messages" variant="ghost" size="sm">Съобщения</ButtonLink>
              </div>
            </section>
          )}

          {status === 'completed' && (
            <section aria-labelledby="review-title" className="rounded-xl border border-line bg-white p-5">
              <h2 id="review-title" className="flex items-center gap-2 text-sm font-medium text-ink"><Star size={16} aria-hidden="true" /> Отзив</h2>
              {reviewed ? (
                <p className="mt-2 text-sm text-success">Вече остави отзив за тази поръчка.</p>
              ) : (
                <>
                  <p className="mt-2 text-sm text-muted">Помогни на другите купувачи с кратка оценка.</p>
                  <ButtonLink href={`/dashboard/my-orders/${order.id}/review`} variant="accent" size="sm" className="mt-3 w-full">Остави отзив</ButtonLink>
                </>
              )}
            </section>
          )}
        </aside>
      </div>
    </div>
  )
}
