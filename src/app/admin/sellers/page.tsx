import { redirect } from 'next/navigation'
import { getCurrentUserAndRole, hasMinRole } from '@/lib/admin-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { recordAudit } from '@/lib/foundation/audit'
import { DashboardHeader } from '@/components/dashboard/PageHeader'
import { SellerVerificationTable, type SellerRow } from '@/components/admin/SellerVerificationTable'
import Link from 'next/link'

export const dynamic = 'force-dynamic'

export default async function AdminSellersPage() {
  const { user, role } = await getCurrentUserAndRole()
  if (!user || !hasMinRole(role, 'operator')) redirect('/admin')
  const { data } = await createAdminClient().from('seller_profiles')
    .select('shop_id, seller_type, verification_status, declared_trader, declared_at, stripe_state, stripe_type_review, shop:shops(name, slug)').order('created_at', { ascending: false }).limit(1000)
  await recordAudit({ actorId: user.id, actorRole: role, action: 'admin.read.sellers', entityType: 'seller_profile', metadata: { rows: data?.length ?? 0 } })
  const rows: SellerRow[] = (data ?? []).map(r => {
    const shop = Array.isArray(r.shop) ? r.shop[0] : r.shop
    return { stripe_state: r.stripe_state, stripe_type_review: r.stripe_type_review, shop_id: r.shop_id, name: shop?.name ?? '—', slug: shop?.slug ?? '', seller_type: r.seller_type, verification_status: r.verification_status, declared_trader: r.declared_trader, declared_at: r.declared_at }
  })
  return (
    <div>
      <DashboardHeader title="Статут на производителите" description={<>{rows.length} магазина · потвърждението не променя видимостта на магазини и обяви</>} />
      <p className="mb-4 text-sm"><Link href="/admin/seller-verification" className="font-medium text-ink underline">Случаи, срокове, история и настройки на декларациите</Link></p>
      <SellerVerificationTable rows={rows} />
    </div>
  )
}
