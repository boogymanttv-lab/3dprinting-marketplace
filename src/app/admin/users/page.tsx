import type { User } from '@supabase/supabase-js'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getCurrentUserAndRole, hasMinRole } from '@/lib/admin-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { recordAudit } from '@/lib/foundation/audit'
import { UsersTable, type AdminUserRow } from '@/components/admin/UsersTable'

import { DashboardHeader } from '@/components/dashboard/PageHeader'

export const dynamic = 'force-dynamic'

export default async function AdminUsersPage({searchParams}:{searchParams:Promise<{q?:string;role?:string;status?:string;plan?:string}>}) {
  const filters=await searchParams
  const { user, role } = await getCurrentUserAndRole()
  if (!user || !hasMinRole(role, 'operator')) redirect('/admin')

  const admin = createAdminClient()

  const q=(filters.q??'').trim().slice(0,100).replace(/[^\p{L}\p{N}@. -]/gu,'')
  const filtered=Boolean(q||filters.role||filters.status||filters.plan)
  const [{data:profiles},{data:shops}]=await Promise.all([
    admin.from('profiles').select('id,full_name,email,role,is_deactivated,created_at'),
    admin.from('shops').select('id,owner_id,name,plan_id,billing_live_plan_id')
  ])
  const matching=(profiles??[]).filter(p=>{
    const owned=(shops??[]).filter(s=>s.owner_id===p.id)
    const text=[p.id,p.full_name,p.email,...owned.map(s=>s.name)].join(' ').toLocaleLowerCase('bg')
    return (!q||text.includes(q.toLocaleLowerCase('bg'))) && (!filters.role||p.role===filters.role)
      && (!filters.status||Boolean(p.is_deactivated)===(filters.status==='disabled'))
      && (!filters.plan||owned.some(s=>s.plan_id===filters.plan||s.billing_live_plan_id===filters.plan))
  })
  const {data:usersPage}=await admin.auth.admin.listUsers({page:1,perPage:1000})
  const allUsers:User[] = usersPage?.users ?? []
  if(filtered){
    const missing=matching.slice(0,100).filter(p=>!allUsers.some(u=>u.id===p.id))
    const extra=await Promise.all(missing.map(p=>admin.auth.admin.getUserById(p.id)))
    allUsers.push(...extra.flatMap(r=>r.data.user?[r.data.user]:[]))
  }
  // G9: the list shows e-mail addresses, so staff access is recorded (count only, no personal data).
  await recordAudit({ actorId: user.id, actorRole: role, action: 'admin.read.users_list', entityType: 'users', metadata: { users: usersPage?.users?.length ?? 0 } })
  const shopOwnerIds = new Set((shops ?? []).map(s => s.owner_id))
  const profileMap = new Map((profiles ?? []).map(p => [p.id, p]))

  const rows: AdminUserRow[] = allUsers
    .filter(u=>!filtered||matching.some(p=>p.id===u.id))
    .map(u => {
      const profile = profileMap.get(u.id)
      return {
        id: u.id,
        email: u.email ?? '—',
        full_name: profile?.full_name ?? null,
        role: (profile?.role as AdminUserRow['role']) ?? 'user',
        is_deactivated: profile?.is_deactivated ?? false,
        email_confirmed: !!u.email_confirmed_at,
        created_at: profile?.created_at ?? u.created_at,
        has_shop: shopOwnerIds.has(u.id),
      }
    })
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())

  return (
    <div>
      <DashboardHeader title="Потребители" description={<>{rows.length} регистрирани акаунта</>} />
      {role==='super_admin'&&<Link className="mb-4 inline-block underline" href="/admin/privileges">Управление на привилегии</Link>}
      <form className="mb-4 flex flex-wrap gap-2" method="get">
        <input name="q" defaultValue={filters.q} placeholder="Име, имейл, UID или магазин" className="rounded border border-line px-3 py-2"/>
        <select name="role" defaultValue={filters.role??''} className="rounded border border-line px-3 py-2"><option value="">Всички роли</option>{['user','moderator','operator','super_admin'].map(r=><option key={r}>{r}</option>)}</select>
        <select name="status" defaultValue={filters.status??''} className="rounded border border-line px-3 py-2"><option value="">Всички статуси</option><option value="active">Активни</option><option value="disabled">Деактивирани</option></select>
        <select name="plan" defaultValue={filters.plan??''} className="rounded border border-line px-3 py-2"><option value="">Всички планове</option>{['free','build','pro','business','starter','unlimited'].map(r=><option key={r}>{r}</option>)}</select>
        <button className="rounded border border-line px-3 py-2">Филтрирай</button>
      </form>
      <UsersTable users={rows} viewerRole={role} viewerId={user.id} />
    </div>
  )
}
