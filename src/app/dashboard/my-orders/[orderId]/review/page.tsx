import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import { ButtonLink } from '@/components/ui/Button'
import { DashboardHeader } from '@/components/dashboard/PageHeader'
import { ReviewForm } from './ReviewForm'

interface Props {
  params: Promise<{ orderId: string }>
}

export default async function ReviewPage({ params }: Props) {
  const { orderId } = await params
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  // Fetch the order — must belong to this user and be completed
  const { data: order } = await supabase
    .from('orders')
    .select('*, shop:shops(id, name)')
    .eq('id', orderId)
    .eq('buyer_id', user.id)
    .eq('status', 'completed')
    .maybeSingle()

  if (!order) redirect('/dashboard/my-orders')

  // Check if already reviewed
  const { data: existing } = await supabase
    .from('reviews')
    .select('id')
    .eq('order_id', orderId)
    .maybeSingle()

  if (existing) redirect('/dashboard/my-orders')

  return (
    <div className="max-w-lg">
      <DashboardHeader title="Остави отзив" description="Помогни на другите купувачи."
        actions={<ButtonLink href="/dashboard/my-orders" variant="secondary">Назад</ButtonLink>} />
      <div className="rounded-xl border border-line bg-white p-6">
        <ReviewForm orderId={orderId} shopId={order.shop_id} listingId={order.listing_id} listingTitle={order.listing_title} shopName={order.shop?.name ?? ''} />
      </div>
    </div>
  )
}
