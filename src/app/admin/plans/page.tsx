import { redirect } from 'next/navigation'
import { getCurrentUserAndRole } from '@/lib/admin-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { PlansAdmin, type AdminPlanRow } from './PlansAdmin'
import { PlanNoticeWorkflow } from './PlanNoticeWorkflow'
import { noticeWorkflow, noticeSendingReady, proposedNoticeDate } from '@/lib/plans/notice-workflow'

import { DashboardHeader } from '@/components/dashboard/PageHeader'

export const dynamic = 'force-dynamic'

export default async function AdminPlansPage() {
  const { user, role } = await getCurrentUserAndRole()
  if (!user) redirect('/login?redirectTo=/admin/plans')
  if (role !== 'super_admin') redirect('/admin')

  const admin = createAdminClient()
  const [{ data: plans }, { data: shops }] = await Promise.all([
    admin.from('plans').select('*').order('sort_order'),
    admin.from('shops').select('plan_id'),
  ])

  const workflow = await noticeWorkflow(admin)

  const counts: Record<string, number> = {}
  for (const s of shops ?? []) counts[s.plan_id] = (counts[s.plan_id] ?? 0) + 1

  const rows: AdminPlanRow[] = (plans ?? []).map(p => ({
    id: p.id,
    name: p.name,
    price_monthly: Number(p.price_monthly ?? 0),
    price_yearly: Number(p.price_yearly ?? 0),
    max_listings: p.max_listings,
    description: p.description,
    features: Array.isArray(p.features) ? p.features : [],
    has_stripe_monthly: !!p.stripe_price_id_monthly,
    has_stripe_yearly: !!p.stripe_price_id_yearly,
    shops: counts[p.id] ?? 0,
  }))

  return (
    <div>
      <DashboardHeader title="Планове" description={<>
          Цени, лимит на обяви и описание на плановете. Промяната на цена създава нова цена в Stripe:
          новите абонати плащат новата, а текущите остават на старата.
        </>} />
      <PlanNoticeWorkflow workflow={workflow} proposed={proposedNoticeDate()} sendingReady={noticeSendingReady()} />
      <PlansAdmin plans={rows} />
    </div>
  )
}
