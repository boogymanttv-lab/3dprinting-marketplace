import { OrderNotifications } from '@/components/orders/OrderNotifications'
import { sellerFinance } from '@/lib/billing/seller-finance'
import { OrderState } from '@/components/orders/OrderState'
import { OrderRefresh } from '@/components/orders/OrderRefresh'
import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import Link from 'next/link'
import Image from 'next/image'
import { formatPrice, formatRelativeTime } from '@/lib/utils'
import { type OrderStatus } from '@/types'
import { Plus, Package, ShoppingBag, Star, TrendingUp } from 'lucide-react'
import { OrderActions } from './orders/OrderActions'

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

  const { data: orders } = await supabase
    .from('orders')
    .select('*, buyer:profiles(full_name)')
    .eq('shop_id', shop.id)
    .order('created_at', { ascending: false })
    .limit(10)

  const { count: listingCount } = await supabase
    .from('listings')
    .select('*', { count: 'exact', head: true })
    .eq('shop_id', shop.id)
    .eq('is_active', true)
    .eq('is_request_order', false)

  const { count: newOrderCount } = await supabase
    .from('orders')
    .select('*', { count: 'exact', head: true })
    .eq('shop_id', shop.id)
    .eq('status', 'new')

  const finance = await sellerFinance(shop.id, user.id)
  const maxListings = shop.plan?.max_listings

  return (
    <div className="max-w-7xl mx-auto px-4 py-8 grid grid-cols-1 lg:grid-cols-[220px_1fr] gap-6">
      <OrderRefresh />
      {/* Sidebar */}
      <aside>
        <div className="rounded-2xl border p-5 mb-4" style={{ background: 'var(--card)', borderColor: 'var(--border)' }}>
          <div className="w-12 h-12 rounded-xl flex items-center justify-center text-xl mb-3 overflow-hidden relative flex-shrink-0"
            style={{ background: shop.logo_url ? 'var(--bg3)' : 'linear-gradient(135deg, #6366f1, #8b5cf6)' }}>
            {shop.logo_url
              ? <Image src={shop.logo_url} alt={`${shop.name} лого`} fill className="object-cover" />
              : null
            }
          </div>
          <p className="font-bold text-base">{shop.name}</p>
          <p className="text-xs mt-0.5" style={{ color: 'var(--muted)' }}>
            Планrove: <span style={{ color: 'var(--accent)' }}>{shop.plan?.name ?? 'Free'}</span>
          </p>
          {maxListings && (
            <div className="mt-3">
              <div className="flex justify-between text-xs mb-1" style={{ color: 'var(--muted)' }}>
                <span>{listingCount ?? 0} / {maxListings} обяви</span>
              </div>
              <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--bg3)' }}>
                <div className="h-full rounded-full" style={{
                  background: 'var(--accent)',
                  width: `${Math.min(100, ((listingCount ?? 0) / maxListings) * 100)}%`
                }} />
              </div>
            </div>
          )}
        </div>

        <nav className="space-y-1">
          {[
            { href: '/dashboard', label: 'Обобщение' },
            { href: '/dashboard/listings', label: 'Мои обяви' },
            { href: '/dashboard/orders', label: 'Получени поръчки' },
            { href: '/dashboard/my-orders', label: 'Моите поръчки' },
            { href: '/dashboard/requests', label: 'Заявки' },
            { href: '/messages', label: 'Съобщения' },
            { href: '/dashboard/reviews', label: 'Ревюта' },
            { href: '/dashboard/credits', label: 'Кредити и промоции' },
            { href: '/plans', label: 'Абонамент' },
            { href: '/dashboard/settings', label: 'Настройки' },
          ].map(item => (
            <Link key={item.href} href={item.href} className="dash-nav-link">
              {item.label}
            </Link>
          ))}
        </nav>
      </aside>

      {/* Main */}
      <div>
        <div className="flex items-center justify-between mb-6">
          <div>
            <h1 className="text-xl font-black">Добре дошъл, {shop.name} </h1>
            <p className="text-sm mt-0.5" style={{ color: 'var(--muted)' }}>Ето резюме на магазина ти</p>
          </div>
          <Link href="/dashboard/listings/new" className="btn-primary">
            <Plus size={15} /> Нова обява
          </Link>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
          {[
            { icon: <Package size={18} />, num: `${listingCount ?? 0}${maxListings ? `/${maxListings}` : ''}`, label: 'Активни обяви' },
            { icon: <ShoppingBag size={18} />, num: newOrderCount ?? 0, label: 'Поръчки със статус Нова', highlight: true },
            { icon: <TrendingUp size={18} />, num: finance ? formatPrice(finance.totals / 100) : '—', label: 'Потвърден картов оборот · всички записи' },
            { icon: <Star size={18} />, num: shop.rating > 0 ? `${shop.rating.toFixed(1)} ` : '—', label: 'Рейтинг' },
          ].map((stat, i) => (
            <div key={i} className="rounded-xl border p-4"
              style={{
                background: stat.highlight && (newOrderCount ?? 0) > 0 ? 'rgba(240,138,36,0.05)' : 'var(--card)',
                borderColor: stat.highlight && (newOrderCount ?? 0) > 0 ? 'var(--accent)' : 'var(--border)',
              }}>
              <div className="mb-2" style={{ color: 'var(--muted)' }}>{stat.icon}</div>
              <div className="text-2xl font-black" style={{ color: 'var(--accent)' }}>{stat.num}</div>
              <div className="text-xs mt-1" style={{ color: 'var(--muted)' }}>{stat.label}</div>
            </div>
          ))}
        </div>

        <OrderNotifications db={supabase} userId={user.id} audience="seller" />
        {finance && <section className="rounded-xl border p-4 mb-5" style={{ background:'var(--card)', borderColor:'var(--border)' }}>
          <h2 className="font-bold mb-1">Stripe разчет</h2>
          <p className="text-xs mb-3" style={{ color:'var(--muted)' }}>
            Последни {finance.shown} от {finance.count} потвърдени картови продажби. Офлайн плащанията са извън разчета.
          </p>
          <dl className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-sm">
            {([
              ['Комисиона', finance.details?.platform],
              ['Stripe такси', finance.details?.processing],
              ['Други такси', finance.details?.other],
              ['Нето на първоначалните плащания', finance.details?.net],
              ['Нето без корекции', finance.netWithoutAdjustments],
              ['Оспорено · вкл. приключили случаи', finance.disputed],
              ['Stripe балансов ефект от спорове', finance.disputeBalance],
              ['Възстановено на клиенти', finance.details?.refunded],
              ['В Stripe баланс в изчакване (EUR)', finance.pending],
            ] as const).map(([label, amount]) => <div key={label}>
              <dt style={{ color:'var(--muted)' }}>{label}</dt>
              <dd className="font-bold">{typeof amount === 'number' ? formatPrice(amount / 100) : '—'}</dd>
            </div>)}
          </dl>
          {(finance.disputed > 0 || (finance.details?.refunded ?? 0) > 0) &&
            <p className="text-xs mt-3" style={{ color:'var(--muted)' }}>Окончателното нето изисква сверяване на балансовите корекции.</p>}
        </section>}

        {/* Orders */}
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-bold text-base">Последни поръчки</h2>
          <Link href="/dashboard/orders" className="text-xs" style={{ color: 'var(--muted)' }}>
            Виж всички →
          </Link>
        </div>

        <div className="space-y-3">
          {orders?.length === 0 && (
            <div className="rounded-xl border p-10 text-center" style={{ background: 'var(--card)', borderColor: 'var(--border)' }}>
              <p className="text-sm" style={{ color: 'var(--muted)' }}>Нямаш поръчки още</p>
            </div>
          )}
          {orders?.map(order => {

            return (
              <div key={order.id} className="rounded-xl border p-4 flex items-center gap-4"
                style={{ background: 'var(--card)', borderColor: 'var(--border)' }}>
                <div className="w-11 h-11 rounded-xl flex items-center justify-center text-xl flex-shrink-0"
                  style={{ background: 'var(--bg3)' }}>
                  
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold truncate">{order.listing_title} × {order.quantity}</p>
                  <p className="text-xs mt-0.5" style={{ color: 'var(--muted)' }}>
                    {order.buyer?.full_name ?? 'Клиент'} · {formatRelativeTime(order.created_at)}
                  </p>
                </div>
                <p className="font-black text-base flex-shrink-0" style={{ color: 'var(--accent)' }}>
                  {formatPrice(order.total_amount)}
                </p>
                <div className="flex items-center gap-2 flex-shrink-0">
                  <OrderState status={order.status as OrderStatus} method={order.payment_method} intent={order.stripe_payment_intent_id} />
                  <OrderActions orderId={order.id} status={order.status as OrderStatus} />
                </div>
              </div>
            )
          })}
        </div>
      </div>

      <style>{`
        .btn-primary {
          display: inline-flex; align-items: center; gap: 6px;
          background: var(--accent); color: #fff;
          padding: 9px 18px; border-radius: 9px;
          font-size: 14px; font-weight: 700; border: none; cursor: pointer;
          transition: opacity 0.15s; text-decoration: none;
        }
        .btn-primary:hover { opacity: 0.88; }
        .dash-nav-link {
          display: flex; align-items: center; gap: 12px;
          padding: 10px 12px; border-radius: 12px;
          font-size: 14px; font-weight: 500;
          color: var(--muted); text-decoration: none;
          transition: background 0.15s, color 0.15s;
        }
        .dash-nav-link:hover { background: var(--bg3); color: var(--text); }
      `}</style>
    </div>
  )
}
