import { redirect } from 'next/navigation'
import { getCurrentUserAndRole } from '@/lib/admin-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { BlogAdmin, type PostRow } from './BlogAdmin'

import { DashboardHeader } from '@/components/dashboard/PageHeader'

export const dynamic = 'force-dynamic'

export default async function AdminBlogPage() {
  const { user, role } = await getCurrentUserAndRole()
  if (!user) redirect('/login?redirectTo=/admin/blog')
  if (role !== 'super_admin') redirect('/admin')

  const admin = createAdminClient()
  const { data } = await admin.from('blog_posts').select('*').order('published_at', { ascending: false })

  return (
    <div>
      <DashboardHeader title="Блог" description={<>
          Статии за SEO. Публикуват се на /blog и влизат автоматично в sitemap.
        </>} />
      <BlogAdmin posts={(data ?? []) as PostRow[]} />
    </div>
  )
}
