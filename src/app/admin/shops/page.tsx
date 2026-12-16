import { redirect } from 'next/navigation'
import { getCurrentUserAndRole, hasMinRole } from '@/lib/admin-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { ShopsTable, type AdminShopRow } from '@/components/admin/ShopsTable'

import { DashboardHeader } from '@/components/dashboard/PageHeader'

export const dynamic = 'force-dynamic'

export default async function AdminShopsPage() {
  const { user, role } = await getCurrentUserAndRole()
  if (!user || !hasMinRole(role, 'operator')) redirect('/admin')

  const admin = createAdminClient()

  const [{ data: shops }, { data: plans }] = await Promise.all([
    admin
      .from('shops')
      .select('id, name, slug, city, is_active, plan_id, billing_interval, stripe_subscription_id, plan_starts_at, plan_expires_at, total_sales, review_count, rating, created_at, verified_at, top_at, stripe_connect_charges_enabled, owner:profiles(email, full_name)')
      .order('created_at', { ascending: false }),
    admin.from('plans').select('id, name').order('sort_order'),
  ])

  const rows: AdminShopRow[] = (shops ?? []).map(shop => {
    const owner = Array.isArray(shop.owner) ? shop.owner[0] : shop.owner
    return {
      id: shop.id,
      name: shop.name,
      slug: shop.slug,
      city: shop.city,
      is_active: shop.is_active,
      plan_id: shop.plan_id,
      billing_interval: shop.billing_interval,
      stripe_subscription_id: shop.stripe_subscription_id,
      plan_starts_at: shop.plan_starts_at ?? null,
      plan_expires_at: shop.plan_expires_at ?? null,
      total_sales: shop.total_sales,
      review_count: shop.review_count ?? 0,
      rating: Number(shop.rating ?? 0),
      verified_at: shop.verified_at ?? null,
      top_at: shop.top_at ?? null,
      connect_verified: !!shop.stripe_connect_charges_enabled,
      created_at: shop.created_at,
      owner_email: owner?.email ?? null,
    }
  })

  return (
    <div>
      <DashboardHeader title="Магазини" description={<>{rows.length} общо</>} />

      <ShopsTable shops={rows} plans={plans ?? []} isSuperAdmin={role === 'super_admin'} />
    </div>
  )
}
