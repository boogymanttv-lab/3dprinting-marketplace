import { redirect } from 'next/navigation'
import { getCurrentUserAndRole, hasMinRole } from '@/lib/admin-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { recordAudit } from '@/lib/foundation/audit'
import { UsersTable, type AdminUserRow } from '@/components/admin/UsersTable'

import { DashboardHeader } from '@/components/dashboard/PageHeader'

export const dynamic = 'force-dynamic'

export default async function AdminUsersPage() {
  const { user, role } = await getCurrentUserAndRole()
  if (!user || !hasMinRole(role, 'operator')) redirect('/admin')

  const admin = createAdminClient()

  const [{ data: usersPage }, { data: profiles }, { data: shops }] = await Promise.all([
    admin.auth.admin.listUsers({ page: 1, perPage: 1000 }),
    admin.from('profiles').select('id, full_name, role, is_deactivated, created_at'),
    admin.from('shops').select('owner_id'),
  ])

  // G9: the list shows e-mail addresses, so staff access is recorded (count only, no personal data).
  await recordAudit({ actorId: user.id, actorRole: role, action: 'admin.read.users_list', entityType: 'users', metadata: { users: usersPage?.users?.length ?? 0 } })
  const shopOwnerIds = new Set((shops ?? []).map(s => s.owner_id))
  const profileMap = new Map((profiles ?? []).map(p => [p.id, p]))

  const rows: AdminUserRow[] = (usersPage?.users ?? [])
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
      <UsersTable users={rows} viewerRole={role} viewerId={user.id} />
    </div>
  )
}
