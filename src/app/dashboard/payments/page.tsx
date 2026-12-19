import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { sellerFinance } from '@/lib/billing/seller-finance'
import { formatPrice } from '@/lib/utils'
import { PAYMENT_METHOD_LABELS, type PaymentMethod } from '@/types'
import { DashboardHeader, StatCard } from '@/components/dashboard/PageHeader'
import { SellerCardPayments } from '@/components/dashboard/SellerCardPayments'

export const dynamic = 'force-dynamic'

// Moved unchanged from the dashboard overview: order totals from the shop's own orders, and the
// Stripe settlement (only for shops with confirmed card payments). No new Stripe calls are made.
export default async function PaymentsPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login?redirectTo=/dashboard/payments')

  const { data: shop } = await supabase.from('my_shop').select('id, name').eq('owner_id', user.id).maybeSingle()
  if (!shop) redirect('/open-shop')

  const [{ data: orders }, finance] = await Promise.all([
    supabase.from('orders').select('total_amount, status, payment_method').eq('shop_id', shop.id),
    sellerFinance(shop.id, user.id),
  ])
  const completed = (orders ?? []).filter(order => order.status === 'completed')
  const open = (orders ?? []).filter(order => !['completed', 'cancelled'].includes(order.status))
  const sum = (rows: typeof completed) => rows.reduce((total, row) => total + Number(row.total_amount ?? 0), 0)
  const byMethod = new Map<string, { count: number; total: number }>()
  for (const order of completed) {
    const entry = byMethod.get(order.payment_method) ?? { count: 0, total: 0 }
    byMethod.set(order.payment_method, { count: entry.count + 1, total: entry.total + Number(order.total_amount ?? 0) })
  }

  return (
    <div className="max-w-5xl">
      <DashboardHeader title="Приходи и плащания" description="Стойност на поръчките по статус и разчет на картовите плащания." />
      <div className="mb-6"><SellerCardPayments id="card-payments" /></div>

      <div className="mb-8 grid grid-cols-2 gap-3 lg:grid-cols-3 lg:gap-4">
        <StatCard label="Завършени поръчки" value={formatPrice(sum(completed))} hint={`${completed.length} ${completed.length === 1 ? 'поръчка' : 'поръчки'}`} href="/dashboard/orders" />
        <StatCard label="В процес" value={formatPrice(sum(open))} hint={`${open.length} ${open.length === 1 ? 'поръчка' : 'поръчки'}`} href="/dashboard/orders" />
        <StatCard label="Картов оборот (Stripe)" value={finance ? formatPrice(finance.totals / 100) : '—'} hint="Потвърдени картови плащания" />
      </div>

      {byMethod.size > 0 && (
        <section aria-labelledby="by-method" className="mb-8 rounded-xl border border-line bg-white p-5">
          <h2 id="by-method" className="mb-3 font-semibold text-ink">Завършени поръчки по начин на плащане</h2>
          <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-3">
            {[...byMethod.entries()].map(([method, entry]) => (
              <div key={method}>
                <dt className="text-muted">{PAYMENT_METHOD_LABELS[method as PaymentMethod] ?? method}</dt>
                <dd className="font-semibold text-ink">{formatPrice(entry.total)} <span className="font-normal text-muted">· {entry.count}</span></dd>
              </div>
            ))}
          </dl>
        </section>
      )}

        {finance ? <section aria-labelledby="stripe-settlement" className="mb-5 rounded-xl border border-line bg-white p-5">
          <h2 id="stripe-settlement" className="mb-1 font-semibold text-ink">Stripe разчет</h2>
          <p className="mb-4 text-[13px] text-muted">
            Последни {finance.shown} от {finance.count} потвърдени картови продажби. Офлайн плащанията са извън разчета.
          </p>
          {!finance.linked && <p className="mb-4 rounded-lg bg-subtle p-3 text-[13px] text-muted">Връзката със Stripe е прекратена. Историята по-долу е от записаните плащания; наличностите в Stripe не се показват.</p>}
          <dl className="grid grid-cols-2 gap-x-4 gap-y-4 text-sm sm:grid-cols-3">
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
              <dt className="text-muted">{label}</dt>
              <dd className="font-semibold text-ink tabular-nums">{typeof amount === 'number' ? formatPrice(amount / 100) : '—'}</dd>
            </div>)}
          </dl>
          {(finance.disputed > 0 || (finance.details?.refunded ?? 0) > 0) &&
            <p className="mt-4 text-[13px] text-muted">Окончателното нето изисква сверяване на балансовите корекции.</p>}
        </section> : (
          <p className="rounded-xl border border-dashed border-line-strong bg-subtle p-6 text-sm text-muted">
            Още няма потвърдени картови плащания. Наложеният платеж и личното плащане се уреждат директно с купувача.
          </p>
        )}

      <p className="mt-6 text-[13px] text-muted">
        Настройките за изплащане с карта са в <Link href="/dashboard/settings" className="font-medium text-ink underline-offset-4 hover:underline">Настройки</Link>.
      </p>
    </div>
  )
}
