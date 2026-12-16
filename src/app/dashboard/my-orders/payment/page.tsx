import { buttonClass } from '@/components/ui/Button'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { cardSessionId, confirmedOrder, orderNumber } from '@/lib/order-display'
import { ORDER_STATUS_LABELS, type OrderStatus } from '@/types'
import { formatPrice } from '@/lib/utils'
import { OrderRefresh } from '@/components/orders/OrderRefresh'

export const dynamic = 'force-dynamic'

export default async function PaymentResult({ searchParams }: { searchParams: Promise<{ session_id?: string }> }) {
  const { session_id: session } = await searchParams
  if (typeof session !== 'string' || !cardSessionId.test(session)) redirect('/dashboard/my-orders')
  const db = await createClient()
  const { data: { user } } = await db.auth.getUser()
  if (!user) redirect('/login?redirectTo=' + encodeURIComponent('/dashboard/my-orders/payment?session_id=' + session))

  const { data: binding, error } = await createAdminClient().from('billing_checkouts').select('state,intent,amount')
    .eq('session_id', session).eq('user_id', user.id).eq('kind','order_payment').maybeSingle()
  const orders = db.from('orders').select('id,status,payment_method,total_amount,stripe_payment_intent_id')
  if (process.env.STRIPE_MODE === 'live') orders.eq('stripe_v2_order', true)
  const orderResult = binding?.state === 'paid' && binding.intent
    ? await orders
      .eq('buyer_id',user.id).eq('stripe_payment_intent_id',binding.intent).maybeSingle()
    : null
  const order = orderResult?.data ?? null
  const success = binding && order && confirmedOrder(binding,order)
  const waiting = !!error || !!binding && (binding.state === 'pending' || binding.state === 'paid') && !success
  const title = success ? 'Плащането е успешно' : waiting ? 'Очакваме потвърждение' : 'Няма потвърдена поръчка'

  return (
    <div className="max-w-2xl">
      <section className="rounded-xl border border-line bg-white p-6 sm:p-8">
        <h1 className="mb-4 text-2xl font-semibold text-ink">{title}</h1>
        {success && order ? (
          <dl className="mb-6 grid grid-cols-2 gap-3 text-sm [&>dt]:text-muted [&>dd]:font-medium [&>dd]:text-ink">
            <dt>Поръчка</dt><dd>{orderNumber(order.id)}</dd>
            <dt>Платена сума</dt><dd>{formatPrice(order.total_amount,'EUR')}</dd>
            <dt>Начин на плащане</dt><dd>Карта</dd>
            <dt>Статус на плащането</dt><dd>Потвърдено</dd>
            <dt>Статус на поръчката</dt><dd>{ORDER_STATUS_LABELS[order.status as OrderStatus]}</dd>
          </dl>
        ) : <p className="mb-6 text-sm" role="status">{waiting
          ? 'Проверяваме плащането и записа на поръчката. Можеш да обновиш резултата тук или да провериш по-късно в Моите поръчки.'
          : 'За тази сесия няма потвърдено плащане в твоя профил.'}</p>}
        <div className="flex flex-wrap gap-3 items-center">
          {waiting && <OrderRefresh result />}
          <Link className={success ? buttonClass('primary', 'md') : buttonClass('secondary', 'md')} href={success && order
            ? '/dashboard/my-orders?order=' + order.id + '#order-' + order.id : '/dashboard/my-orders'}>
            {success ? 'Подробности за поръчката' : 'Моите поръчки'}
          </Link>
          <Link className={buttonClass('ghost', 'md')} href="/">Продължи да пазаруваш</Link>
        </div>
      </section>
    </div>
  )
}
