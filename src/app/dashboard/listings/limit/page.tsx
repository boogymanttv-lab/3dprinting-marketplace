import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { shopTransition } from '@/lib/plans/transition'
import { DashboardHeader } from '@/components/dashboard/PageHeader'
import { ButtonLink } from '@/components/ui/Button'
import { LimitChooser } from './LimitChooser'

export const dynamic = 'force-dynamic'

export default async function LimitChoicePage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login?redirectTo=/dashboard/listings/limit')
  const { data: shop } = await supabase.from('my_shop').select('id').eq('owner_id', user.id).maybeSingle()
  if (!shop) redirect('/open-shop')
  const admin = createAdminClient()
  const transition = await shopTransition(admin, shop.id)
  if (!transition || !['grace', 'awaiting_availability'].includes(transition.phase)) {
    return (
      <div className="max-w-3xl">
        <DashboardHeader title="Избор на активни обяви" description="Изборът е достъпен само през преходния период." />
        <p className="rounded-xl border border-line bg-white p-6 text-sm text-muted">В момента няма преходен период. Всички твои активни обяви остават активни.</p>
        <ButtonLink href="/dashboard/listings" variant="secondary" size="sm" className="mt-4">Към обявите</ButtonLink>
      </div>
    )
  }
  const [{ data: listings }, { data: chosen }] = await Promise.all([
    supabase.from('listings').select('id, title, price, currency, created_at').eq('shop_id', shop.id).eq('is_active', true).eq('is_request_order', false).order('created_at', { ascending: false }),
    admin.from('plan_transition_choices').select('listing_id').eq('shop_id', shop.id),
  ])
  return (
    <div className="max-w-3xl">
      <DashboardHeader title="Избор на активни обяви"
        description={`Новият лимит е ${transition.futureCap ?? 'без ограничение'}. Избери кои обяви да останат активни; останалите ще бъдат скрити (не изтрити) след крайната дата.`} />
      <LimitChooser listings={(listings ?? []) as { id: string; title: string; price: number; currency: string; created_at: string }[]}
        chosen={(chosen ?? []).map(row => row.listing_id)} futureCap={transition.futureCap} />
    </div>
  )
}
