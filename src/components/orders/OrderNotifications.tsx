import type { SupabaseClient } from '@supabase/supabase-js'
import { orderNumber } from '@/lib/order-display'

export async function OrderNotifications({ db, userId, audience }: {
  db: SupabaseClient; userId: string; audience: 'buyer' | 'seller'
}) {
  const filter = () => db.from('order_notifications')
  const [unread, latest] = await Promise.all([
    filter().select('order_id', { count:'exact', head:true }).eq('recipient_id',userId).eq('audience',audience).is('read_at',null),
    filter().select('order_id,read_at').eq('recipient_id',userId).eq('audience',audience).is('read_at',null)
      .order('created_at',{ascending:false}).limit(5),
  ])
  if (!unread.count || !latest.data?.length) return null
  return <section className="rounded-xl border p-4 mb-5" style={{ background:'var(--card)', borderColor:'var(--border)' }}>
    <h2 className="font-bold mb-2">Непрочетени известия ({unread.count})</h2>
    <ul className="space-y-2 text-sm">{latest.data.map(row => <li key={row.order_id}>
      <form method="post" action="/api/orders/notification">
        <input type="hidden" name="order" value={row.order_id} />
        <input type="hidden" name="audience" value={audience} />
        <button type="submit" className="text-sm font-bold" style={{ color:'var(--accent)' }}>
          {audience === 'seller' ? 'Платена поръчка' : 'Потвърдено плащане'} {orderNumber(row.order_id)}
        </button>
      </form>
    </li>)}</ul>
  </section>
}
