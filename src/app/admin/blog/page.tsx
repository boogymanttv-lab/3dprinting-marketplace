import { redirect } from 'next/navigation'
import { getCurrentUserAndRole } from '@/lib/admin-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { BlogAdmin, type PostRow } from './BlogAdmin'

export const dynamic = 'force-dynamic'

export default async function AdminBlogPage() {
  const { user, role } = await getCurrentUserAndRole()
  if (!user) redirect('/login?redirectTo=/admin/blog')
  if (role !== 'super_admin') redirect('/admin')

  const admin = createAdminClient()
  const { data } = await admin.from('blog_posts').select('*').order('published_at', { ascending: false })

  return (
    <div>
      <div className="mb-5">
        <h1 className="text-2xl font-semibold text-ink">Блог</h1>
        <p className="text-sm" style={{ color: 'var(--muted)' }}>
          Статии за SEO. Публикуват се на /blog и влизат автоматично в sitemap.
        </p>
      </div>
      <BlogAdmin posts={(data ?? []) as PostRow[]} />
    </div>
  )
}
