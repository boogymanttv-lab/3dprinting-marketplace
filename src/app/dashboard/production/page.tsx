import { notFound, redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { DashboardHeader } from '@/components/dashboard/PageHeader'
import { EmptyState } from '@/components/ui/States'
import { loadProduction } from '@/components/manufacturing/ProductionTimeline'
import { manufacturingEnabled } from '@/lib/manufacturing/spec'
import { orderNumber } from '@/lib/order-display'
import { ProductionBoard, type BoardOrder } from './ProductionBoard'

export const dynamic = 'force-dynamic'

/** 006: the maker's production dashboard for orders that came from accepted offers. The order status stays in the existing orders area; stages, notes and photos are added here. */
export default async function ProductionPage() {
  if (!manufacturingEnabled()) notFound()
  const { data: { user } } = await (await createClient()).auth.getUser()
  if (!user) redirect('/login?redirectTo=/dashboard/production')
  const admin = createAdminClient()
  const { data: shop } = await admin.from('shops').select('id, name').eq('owner_id', user.id).maybeSingle()
  if (!shop) redirect('/open-shop')
  const { data: rows } = await admin.from('orders').select('id, listing_title, quantity, total_amount, status, created_at, listing:listings!inner(is_request_order)')
    .eq('shop_id', shop.id).eq('listing.is_request_order', true).order('created_at', { ascending: false }).limit(40)
  const orders: BoardOrder[] = []
  for (const o of rows ?? []) {
    const data = o.status === 'new' || o.status === 'cancelled' ? null : await loadProduction(o.id)
    orders.push({ id: o.id, number: orderNumber(o.id), title: o.listing_title, quantity: o.quantity, total: Number(o.total_amount), status: o.status, production: data })
  }
  return (
    <>
      <DashboardHeader title="Производство" description={`${shop.name} · поръчки по приети оферти.`} />
      {orders.length === 0
        ? <EmptyState title="Още няма поръчки по оферти" description="Когато купувач приеме твоя оферта, поръчката се появява тук." />
        : <ProductionBoard orders={orders} />}
    </>
  )
}
