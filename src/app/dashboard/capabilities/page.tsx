import { notFound, redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { DashboardHeader } from '@/components/dashboard/PageHeader'
import { manufacturingEnabled } from '@/lib/manufacturing/spec'
import { CapabilitiesForm, type Capabilities } from './CapabilitiesForm'

export const dynamic = 'force-dynamic'

/** 006: what this maker can produce. Matching only uses what is written here; nothing is guessed. 404 while PRINTINGBG_MANUFACTURING is off. */
export default async function CapabilitiesPage() {
  if (!manufacturingEnabled()) notFound()
  const { data: { user } } = await (await createClient()).auth.getUser()
  if (!user) redirect('/login?redirectTo=/dashboard/capabilities')
  const admin = createAdminClient()
  const { data: shop } = await admin.from('shops').select('id, name, is_active').eq('owner_id', user.id).maybeSingle()
  if (!shop) redirect('/open-shop')
  const { data } = await admin.from('shop_capabilities').select('*').eq('shop_id', shop.id).maybeSingle()
  return (
    <>
      <DashboardHeader title="Възможности за производство" description={`${shop.name} · по тези данни те намираме за подходящи заявки.`} />
      <CapabilitiesForm initial={data as Capabilities | null} />
    </>
  )
}
