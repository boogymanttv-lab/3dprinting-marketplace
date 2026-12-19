import { redirect } from 'next/navigation'
import { getCurrentUserAndRole, hasMinRole } from '@/lib/admin-auth'
import AdminControlFrame from '@/components/admin/AdminControlFrame'
import type { Metadata } from 'next'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { robots: { index: false, follow: false } }

// Access rules are unchanged: sign-in required, moderator or higher. Each admin page and API
// route keeps its own stricter role check; the shell only hides links a role cannot open.
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const { user, role } = await getCurrentUserAndRole()

  if (!user) redirect('/login?redirectTo=/admin')
  if (!hasMinRole(role, 'moderator')) redirect('/')

  return <AdminControlFrame role={role}>{children}</AdminControlFrame>
}
