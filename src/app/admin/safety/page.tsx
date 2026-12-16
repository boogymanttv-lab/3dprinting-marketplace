import { redirect } from 'next/navigation'
import { getCurrentUserAndRole, hasMinRole } from '@/lib/admin-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { recordAudit } from '@/lib/foundation/audit'
import { DashboardHeader } from '@/components/dashboard/PageHeader'
import { ActionForm } from '@/components/legal/ActionForm'

export const dynamic = 'force-dynamic'
const CAT: Record<string, string> = { unsafe_product: 'Опасен продукт', counterfeit: 'Фалшификат', illegal: 'Незаконно', other: 'Друго' }

// R6: operator handling of safety reports. Decisions are reasoned and audited; hiding a listing is an explicit choice, never automatic.
export default async function AdminSafetyPage() {
  const { user, role } = await getCurrentUserAndRole()
  if (!user || !hasMinRole(role, 'operator')) redirect('/admin')
  const admin = createAdminClient()
  const { data } = await admin.from('safety_reports').select('id, category, description, status, decision, created_at, listing:listings(id, title)').order('created_at', { ascending: false }).limit(100)
  await recordAudit({ actorId: user.id, actorRole: role, action: 'admin.read.safety', entityType: 'safety_report', metadata: { rows: data?.length ?? 0 } })
  return (
    <div className="max-w-4xl">
      <DashboardHeader title="Сигнали за безопасност" description="Решенията се мотивират, одитират се и се изпращат на подателя." />
      {(data ?? []).length === 0 ? <p className="rounded-xl border border-dashed border-line-strong bg-subtle p-6 text-sm text-muted">Няма сигнали.</p> : <ul className="space-y-3">
        {(data ?? []).map(r => { const l = Array.isArray(r.listing) ? r.listing[0] : r.listing; return (
          <li key={r.id} className="rounded-xl border border-line bg-white p-5 text-sm">
            <p className="flex flex-wrap justify-between gap-2"><span className="font-medium text-ink">{l?.title ?? 'Обява'} · {CAT[r.category]}</span><span className="text-muted">{r.status} · {r.created_at.slice(0, 10)}</span></p>
            <p className="mt-2 whitespace-pre-wrap text-muted">{r.description}</p>
            {r.decision && <p className="mt-2 text-ink">Решение: {r.decision}</p>}
            {(r.status === 'new' || r.status === 'in_review') && <div className="mt-3 border-t border-line pt-3"><ActionForm endpoint={`/api/admin/safety-reports/${r.id}`} method="PATCH" submit="Запази решение" success="Решението е записано." compact fields={[
              { name: 'status', label: 'Решение', type: 'select', required: true, options: [['in_review', 'В преглед'], ['actioned', 'Уважен (мярка)'], ['dismissed', 'Отхвърлен']] },
              { name: 'decision', label: 'Мотиви (задължителни при уважен/отхвърлен)', type: 'textarea', max: 1000 },
              { name: 'hide_listing', label: 'Скрий обявата (изрично решение)', type: 'checkbox' }]} /></div>}
          </li>) })}
      </ul>}
    </div>
  )
}
