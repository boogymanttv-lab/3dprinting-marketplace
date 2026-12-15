import { redirect } from 'next/navigation'
import { Bell } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { OrderNotifications } from '@/components/orders/OrderNotifications'
import { DashboardHeader } from '@/components/dashboard/PageHeader'
import { EmptyState } from '@/components/ui/States'

export const dynamic = 'force-dynamic'

// Today the platform records one kind of notification: confirmed card payments on orders
// (order_notifications). Messages have their own unread state in /messages.
export default async function NotificationsPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login?redirectTo=/account/notifications')

  const [{ data: shop }, { count }] = await Promise.all([
    supabase.from('shops').select('id').eq('owner_id', user.id).maybeSingle(),
    supabase.from('order_notifications').select('order_id', { count: 'exact', head: true }).eq('recipient_id', user.id).is('read_at', null),
  ])

  return (
    <div className="max-w-3xl">
      <DashboardHeader title="Известия" description="Непрочетени известия за плащания по поръчките ти. Отвори известие, за да го маркираш като прочетено." />
      {(count ?? 0) === 0 ? (
        <EmptyState icon={<Bell size={20} aria-hidden="true" />} title="Нямаш непрочетени известия"
          description="Тук ще видиш потвърдени плащания по поръчки. Новите съобщения от магазини са в „Съобщения“." />
      ) : (
        <>
          <OrderNotifications db={supabase} userId={user.id} audience="buyer" />
          {shop && <OrderNotifications db={supabase} userId={user.id} audience="seller" />}
        </>
      )}
    </div>
  )
}
