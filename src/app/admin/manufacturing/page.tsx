import { notFound, redirect } from 'next/navigation'
import { getCurrentUserAndRole, hasMinRole } from '@/lib/admin-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { DashboardHeader, StatCard } from '@/components/dashboard/PageHeader'
import { manufacturingEnabled } from '@/lib/manufacturing/spec'
import { ManufacturingAdmin, type AdminRequest, type AdminShop, type AdminFile } from './ManufacturingAdmin'

export const dynamic = 'force-dynamic'

/** 006 moderation: requests (hide / show), maker capabilities (disable / enable) and private files (remove). Operator and above. 404 while PRINTINGBG_MANUFACTURING is off. */
export default async function AdminManufacturingPage() {
  if (!manufacturingEnabled()) notFound()
  const { user, role } = await getCurrentUserAndRole()
  if (!user) redirect('/login?redirectTo=/admin/manufacturing')
  if (!hasMinRole(role, 'operator')) redirect('/admin')
  const admin = createAdminClient()
  const [{ data: reqs }, { data: caps }, { data: files }, { count: openCount }, { count: orderCount }] = await Promise.all([
    admin.from('requests').select('id, title, status, offer_count, created_at, ops:request_ops(moderation, expires_at)').eq('kind', 'manufacturing').order('created_at', { ascending: false }).limit(100),
    admin.from('shop_capabilities').select('shop_id, accepts_custom, admin_disabled, availability, technologies, materials, shop:shops(name)').order('updated_at', { ascending: false }).limit(200),
    admin.from('request_files').select('id, request_id, name, ext, bytes, state, created_at').order('created_at', { ascending: false }).limit(50),
    admin.from('requests').select('id', { count: 'exact', head: true }).eq('kind', 'manufacturing').eq('status', 'open'),
    admin.from('custom_orders').select('order_id', { count: 'exact', head: true }),
  ])
  const one = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? v[0] : v) ?? null
  const requests: AdminRequest[] = ((reqs ?? []) as unknown as (Omit<AdminRequest, 'moderation' | 'expires_at'> & { ops: { moderation: string; expires_at: string } | { moderation: string; expires_at: string }[] | null })[])
    .map(r => ({ id: r.id, title: r.title, status: r.status, offer_count: r.offer_count, created_at: r.created_at, moderation: one(r.ops)?.moderation ?? 'visible', expires_at: one(r.ops)?.expires_at ?? null }))
  const shops: AdminShop[] = ((caps ?? []) as unknown as { shop_id: string; accepts_custom: boolean; admin_disabled: boolean; availability: string; technologies: string[]; materials: string[]; shop: { name: string } | { name: string }[] | null }[])
    .map(c => ({ shop_id: c.shop_id, name: one(c.shop)?.name ?? 'Магазин', accepts_custom: c.accepts_custom, admin_disabled: c.admin_disabled, availability: c.availability, technologies: c.technologies, materials: c.materials }))
  return (
    <>
      <DashboardHeader title="Производствена мрежа" description="Заявки за производство, възможности на производителите и качени файлове." />
      <div className="mb-8 grid gap-4 sm:grid-cols-3">
        <StatCard label="Отворени заявки" value={openCount ?? 0} />
        <StatCard label="Производители, приемащи поръчки" value={shops.filter(s => s.accepts_custom && !s.admin_disabled).length} />
        <StatCard label="Поръчки в производство" value={orderCount ?? 0} />
      </div>
      <ManufacturingAdmin requests={requests} shops={shops} files={(files ?? []) as AdminFile[]} />
    </>
  )
}
