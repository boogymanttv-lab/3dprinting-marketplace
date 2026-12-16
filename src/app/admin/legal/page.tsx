import { redirect } from 'next/navigation'
import { getCurrentUserAndRole, hasMinRole } from '@/lib/admin-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { recordAudit } from '@/lib/foundation/audit'
import { DashboardHeader } from '@/components/dashboard/PageHeader'

export const dynamic = 'force-dynamic'

const statusText = { draft: 'Чернова — непубликуван', published: 'Публикуван', retired: 'Оттеглен' } as const

export default async function AdminLegalPage() {
  const { user, role } = await getCurrentUserAndRole()
  if (!user || !hasMinRole(role, 'operator')) redirect('/admin')
  const { data } = await createAdminClient().from('legal_documents').select('id, slug, version, title, status, created_at, body').order('slug').order('version', { ascending: false })
  await recordAudit({ actorId: user.id, actorRole: role, action: 'admin.read.legal_documents', entityType: 'legal_document', metadata: { rows: data?.length ?? 0 } })
  return (
    <div>
      <DashboardHeader title="Правни текстове" description="Черновите не се показват публично. Публикуването изисква юридическо потвърждение." />
      {(data ?? []).length === 0 && <p className="text-sm text-muted">Няма заредени текстове.</p>}
      <div className="space-y-3">
        {(data ?? []).map(d => (
          <details key={d.id} className="rounded-xl border border-line bg-white p-4">
            <summary className="cursor-pointer text-sm font-medium text-ink">{d.title} <span className="font-normal text-muted">· {d.slug} v{d.version} · {statusText[d.status as keyof typeof statusText]}</span></summary>
            <pre className="mt-3 max-h-96 overflow-auto whitespace-pre-wrap text-xs leading-relaxed text-muted">{d.body}</pre>
          </details>
        ))}
      </div>
    </div>
  )
}
