import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { availableSubscriptionPlans } from '@/lib/billing/plan-availability'
import { isPaidPlanId } from '@/lib/plans/catalog'
import { SellerSetup } from '@/components/seller/SellerSetup'

export const dynamic = 'force-dynamic'
export default async function SetupPage({ searchParams }: { searchParams: Promise<{ plan?: string; connect_return?: string }> }) {
  const db = await createClient()
  const { data: { user } } = await db.auth.getUser()
  if (!user) redirect('/login?redirectTo=/dashboard/setup')
  const { data: shop } = await db.from('my_shop').select('id,name,description,logo_url,banner_url').eq('owner_id', user.id).maybeSingle()
  if (!shop) redirect('/open-shop')
  const params = await searchParams
  const plans = await availableSubscriptionPlans(shop.id)
  const plan = isPaidPlanId(params.plan) && plans.includes(params.plan) ? params.plan : null
  return <SellerSetup shop={shop} initialPlan={plan} purchasable={plans} returned={params.connect_return === '1'} />
}
