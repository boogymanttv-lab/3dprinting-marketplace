import { redirect } from 'next/navigation'
import { getCurrentUserAndRole, hasMinRole } from '@/lib/admin-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { recordAudit } from '@/lib/foundation/audit'
import { DashboardHeader } from '@/components/dashboard/PageHeader'
import { ActionForm } from '@/components/legal/ActionForm'

export const dynamic = 'force-dynamic'
// G8: internal incident register. Do NOT enter personal data in the free text. The notice deadline is a configurable placeholder (unconfirmed); nothing is sent from here.
export default async function AdminIncidentsPage() {
  const { user, role } = await getCurrentUserAndRole()
  if (!user || !hasMinRole(role, 'super_admin')) redirect('/admin')
  const admin = createAdminClient()
  const { data: items } = await admin.from('security_incidents').select('id, title, description, data_categories, subjects_estimate, risk, status, measures, detected_at, authority_deadline, authority_notified_at, subjects_notified_at').order('detected_at', { ascending: false }).limit(50)
  await recordAudit({ actorId: user.id, actorRole: role, action: 'admin.read.incidents', entityType: 'incident', metadata: { incidents: items?.length ?? 0 } })
  const card = 'mb-6 rounded-xl border border-line bg-white p-5'
  return (
    <div className="max-w-4xl">
      <DashboardHeader title="Регистър на инциденти" description="Нарушения на сигурността. Без лични данни в текста. Срокът за уведомяване е непотвърден." />
      <section className={card}><h2 className="mb-3 font-semibold text-ink">Нов инцидент</h2>
        <ActionForm endpoint="/api/admin/incidents" submit="Запиши" success="Инцидентът е записан." fields={[
          { name: 'title', label: 'Заглавие', required: true, max: 200 }, { name: 'description', label: 'Описание', type: 'textarea', required: true, max: 4000 },
          { name: 'categories', label: 'Категории данни (малки букви, със запетая)', max: 200 }, { name: 'subjects', label: 'Приблизителен брой засегнати', type: 'number' },
          { name: 'risk', label: 'Риск', type: 'select', options: [['unknown', 'Неизвестен'], ['low', 'Нисък'], ['medium', 'Среден'], ['high', 'Висок']] }]} /></section>
      <section className={card}><h2 className="mb-3 font-semibold text-ink">Регистър</h2>
        {(items ?? []).length === 0 ? <p className="text-sm text-muted">Няма инциденти.</p> : <ul className="divide-y divide-line text-sm">{(items ?? []).map(i => <li key={i.id} className="py-3">
          <p className="flex flex-wrap justify-between gap-2"><span className="font-medium text-ink">{i.title}</span><span className="text-muted">{i.status} · риск {i.risk}</span></p>
          <p className="mt-1 text-muted">Открит {String(i.detected_at).slice(0, 16).replace('T', ' ')} · срок за уведомяване {String(i.authority_deadline).slice(0, 16).replace('T', ' ')}{i.authority_notified_at ? ' · органът е уведомен' : ''}{i.subjects_notified_at ? ' · засегнатите са уведомени' : ''}</p>
          <p className="mt-1 whitespace-pre-wrap text-muted">{i.description}</p>{i.measures && <p className="mt-1 text-ink">Мерки: {i.measures}</p>}
          {i.status !== 'closed' && <div className="mt-2"><ActionForm compact endpoint={`/api/admin/incidents/${i.id}`} method="PATCH" submit="Обнови" success="Обновено." fields={[
            { name: 'status', label: 'Статус', type: 'select', options: [['contained', 'Ограничен'], ['assessing', 'В оценка'], ['notified', 'Уведомени'], ['closed', 'Затворен']] },
            { name: 'risk', label: 'Риск', type: 'select', options: [['low', 'Нисък'], ['medium', 'Среден'], ['high', 'Висок']] },
            { name: 'measures', label: 'Мерки (задължителни при затваряне)', type: 'textarea', max: 4000 },
            { name: 'authority_notified', label: 'Органът е уведомен', type: 'checkbox' }, { name: 'subjects_notified', label: 'Засегнатите са уведомени', type: 'checkbox' }]} /></div>}</li>)}</ul>}</section>
    </div>
  )
}
