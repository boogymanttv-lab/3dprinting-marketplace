import { redirect } from 'next/navigation'
import { getCurrentUserAndRole, hasMinRole } from '@/lib/admin-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { recordAudit } from '@/lib/foundation/audit'
import { PRIVACY_LABELS } from '@/lib/foundation/privacy'
import { DashboardHeader } from '@/components/dashboard/PageHeader'
import { ActionForm } from '@/components/legal/ActionForm'
import { ConnectClosePanel, ErasePanel, RetentionRun } from '@/components/legal/PrivacyClient'

export const dynamic = 'force-dynamic'
// G7 + G5: requests (identity check, reasoned close or one extension, guarded erasure, export) and retention policies. Reads are audited as counts only; the page shows
// no message content and no buyer data.
export default async function AdminPrivacyPage() {
  const { user, role } = await getCurrentUserAndRole()
  if (!user || !hasMinRole(role, 'operator')) redirect('/admin')
  const staff = hasMinRole(role, 'super_admin')
  const admin = createAdminClient()
  const [{ data: reqs }, { data: pol }] = await Promise.all([
    admin.from('privacy_requests').select('id, subject_id, kind, status, due_at, extended_until, identity_verified_at, decision, note, created_at').order('created_at', { ascending: false }).limit(50),
    admin.from('retention_policies').select('key, label, days, enabled, last_run_at, last_count').order('key')])
  const live = process.env.STRIPE_MODE === 'live'
  const acct = live ? 'stripe_live_connect_account_id' : 'stripe_connect_account_id'
  const erasers = (reqs ?? []).filter(r => r.kind === 'erasure' && r.subject_id && !['completed', 'rejected'].includes(r.status)).map(r => r.subject_id as string)
  const { data: linked } = erasers.length ? await admin.from('shops').select(`id, owner_id, ${acct}`).in('owner_id', erasers).not(acct, 'is', null) : { data: [] }
  const linkedShop = new Map(((linked ?? []) as unknown as { id: string; owner_id: string }[]).map(s => [s.owner_id, s.id]))
  await recordAudit({ actorId: user.id, actorRole: role, action: 'admin.read.privacy', entityType: 'privacy', metadata: { requests: reqs?.length ?? 0 } })
  const nowMs = await Promise.resolve(new Date().getTime())
  const card = 'mb-6 rounded-xl border border-line bg-white p-5'
  return (
    <div className="max-w-4xl">
      <DashboardHeader title="Поверителност (GDPR)" description="Заявки на потребителите, срокове за съхранение. Нищо необратимо не се изпълнява автоматично." />
      <section className={card}><h2 className="mb-3 font-semibold text-ink">Заявки</h2>
        {(reqs ?? []).length === 0 ? <p className="text-sm text-muted">Няма заявки.</p> : <ul className="divide-y divide-line text-sm">{(reqs ?? []).map(r0 => {
          const r = { ...r0, overdue: new Date(r0.extended_until ?? r0.due_at).getTime() < nowMs }
          const due = new Date(r.extended_until ?? r.due_at); const open = !['completed', 'rejected'].includes(r.status)
          return <li key={r.id} className="py-3">
            <p className="flex flex-wrap justify-between gap-2"><span className="font-medium text-ink">{PRIVACY_LABELS[r.kind as keyof typeof PRIVACY_LABELS]} · {r.status}</span>
              <span className={open && r.overdue ? 'text-danger' : 'text-muted'}>срок {String(due.toISOString()).slice(0, 10)}{r.identity_verified_at ? ' · самоличност потвърдена' : ''}</span></p>
            {r.note && <p className="mt-1 whitespace-pre-wrap text-muted">{r.note}</p>}
            {r.decision && <p className="mt-1 text-ink">Решение: {r.decision}</p>}
            {open && <div className="mt-2 space-y-2">
              {!r.identity_verified_at && <ActionForm compact endpoint={`/api/admin/privacy/${r.id}`} method="PATCH" fixed={{ verify: true }} submit="Потвърди самоличността" success="Потвърдена." fields={[]} />}
              {staff && ['access', 'portability'].includes(r.kind) && r.identity_verified_at && <a className="inline-block text-sm underline" href={`/api/admin/privacy/${r.id}/export`}>Изтегли експорт</a>}
              {staff && r.kind === 'erasure' && r.subject_id && <ErasePanel requestId={r.id} userPrefix={r.subject_id.slice(0, 8)} verified={!!r.identity_verified_at} />}
              {staff && r.kind === 'erasure' && r.subject_id && linkedShop.has(r.subject_id) && <ConnectClosePanel requestId={r.id} shopPrefix={linkedShop.get(r.subject_id)!.slice(0, 8)} verified={!!r.identity_verified_at} />}
              <ActionForm compact endpoint={`/api/admin/privacy/${r.id}`} method="PATCH" submit="Запиши" success="Записано." fields={[
                { name: 'status', label: 'Статус', type: 'select', options: [['in_progress', 'В обработка'], ['completed', 'Приключена'], ['rejected', 'Отхвърлена']] },
                { name: 'decision', label: 'Мотиви (задължителни при приключване или удължаване)', type: 'textarea', max: 1000 },
                { name: 'extend_days', label: 'Удължаване (дни, веднъж)', type: 'number' }]} /></div>}
          </li>})}</ul>}</section>
      <section className={card}><h2 className="mb-1 font-semibold text-ink">Срокове за съхранение</h2>
        <p className="mb-3 text-sm text-muted">Всички политики са изключени и без срок, докато собственикът не ги определи с юрист/счетоводител. Минимум 30 дни. Правилото „data_retention“ и автоматичното прилагане са отделни превключватели.</p>
        <ul className="divide-y divide-line text-sm">{(pol ?? []).map(p => <li key={p.key} className="py-2"><p className="flex justify-between gap-2"><span className="text-ink">{p.label}</span>
          <span className="text-muted">{p.enabled ? 'включена' : 'изключена'} · {p.days ?? 'няма срок'}{p.last_run_at ? ` · последно ${String(p.last_run_at).slice(0, 10)}: ${p.last_count}` : ''}</span></p>
          {staff && <div className="mt-1"><ActionForm compact endpoint="/api/admin/retention" method="PATCH" fixed={{ key: p.key }} submit="Задай" success="Записано." fields={[
            { name: 'days', label: 'Дни', type: 'number', initial: p.days == null ? '' : String(p.days) }, { name: 'enabled', label: 'Включена', type: 'checkbox', initial: p.enabled as unknown as string }]} /></div>}</li>)}</ul>
        {staff && <div className="mt-4"><RetentionRun /></div>}</section>
    </div>
  )
}
