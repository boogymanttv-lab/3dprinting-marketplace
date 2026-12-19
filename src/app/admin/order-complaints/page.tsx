import { redirect } from 'next/navigation'
import { getCurrentUserAndRole, hasMinRole } from '@/lib/admin-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { complaintsAvailable } from '@/lib/foundation/complaint-availability'
import { recordAudit } from '@/lib/foundation/audit'
import { DashboardHeader, StatCard } from '@/components/dashboard/PageHeader'
import { ActionForm } from '@/components/legal/ActionForm'
import { EvidenceUpload } from '@/components/complaints/EvidenceUpload'
import { COMPLAINT_CATEGORIES } from '@/lib/foundation/order-complaints'

export const dynamic = 'force-dynamic'
const when = (v: string | null) => (v ? new Date(v).toLocaleString('bg-BG', { dateStyle: 'short', timeStyle: 'short' }) : '—')

/** D51: administrative queue of ESCALATED order complaints (by the buyer or after the internal 72 h target). Operators and above only; every read is audited. */
export default async function AdminOrderComplaintsPage() {
  const { user, role } = await getCurrentUserAndRole()
  if (!user || !hasMinRole(role, 'operator')) redirect('/admin')
  const enabled = await complaintsAvailable()
  const admin = createAdminClient()
  const { data: list } = enabled ? await admin.from('order_complaints').select('id, order_id, shop_id, category, body, response, escalated_at, escalated_by, created_at').eq('status', 'escalated').order('escalated_at').limit(50) : { data: [] }
  const ids = (list ?? []).map(c => c.id)
  const { data: shops } = ids.length ? await admin.from('shops').select('id, name').in('id', [...new Set((list ?? []).map(c => c.shop_id))]) : { data: [] }
  const shopName = (id: string) => (shops ?? []).find(s => s.id === id)?.name ?? 'Магазин'
  const [{ data: events }, { data: files }] = ids.length ? await Promise.all([
    admin.from('order_complaint_events').select('id, complaint_id, actor_role, action, created_at').in('complaint_id', ids).order('created_at'),
    admin.from('order_complaint_evidence').select('id, complaint_id, mime, bytes').in('complaint_id', ids)]) : [{ data: [] }, { data: [] }]
  if (enabled) await recordAudit({ actorId: user.id, actorRole: role, action: 'admin.read.order_complaints', entityType: 'order_complaint', metadata: { count: list?.length ?? 0 } })
  return (
    <div className="max-w-4xl">
      <DashboardHeader title="Ескалирани рекламации" description="Случаи, насочени от купувача или без отговор над вътрешната цел от 72 ч. Решението се записва в историята и се изпраща на двете страни." />
      <div className="mb-5 grid gap-3 sm:grid-cols-2"><StatCard label="Заредени ескалации" value={enabled?(list??[]).length:"—"} hint="До 50 последни случая"/><StatCard label="Приложени доказателства" value={enabled?(files??[]).length:"—"}/></div>
      {!enabled && <p className="rounded-xl border border-line bg-white p-5 text-sm text-muted">Системата за рекламации не е активна.</p>}
      {enabled && (list ?? []).length === 0 && <p className="rounded-xl border border-line bg-white p-5 text-sm text-muted">Няма ескалирани рекламации.</p>}
      <ul className="space-y-5">{(list ?? []).map(c => (
        <li key={c.id} className="rounded-2xl border border-line bg-white p-5 text-sm shadow-sm">
          <p className="flex flex-wrap justify-between gap-2"><span className="font-medium text-ink">{COMPLAINT_CATEGORIES[c.category as keyof typeof COMPLAINT_CATEGORIES] ?? c.category} · {shopName(c.shop_id)} · поръчка {c.order_id.slice(0, 8)}</span><span className="text-muted">ескалирана {when(c.escalated_at)} ({c.escalated_by === 'buyer' ? 'от купувача' : 'автоматично'})</span></p>
          <p className="mt-2 whitespace-pre-wrap text-ink">{c.body}</p>
          {c.response && <p className="mt-2 whitespace-pre-wrap text-ink"><span className="text-muted">Отговор на производителя: </span>{c.response}</p>}
          <ol className="mt-3 space-y-1 text-muted">{(events ?? []).filter(e => e.complaint_id === c.id).map(e => <li key={e.id}>{when(e.created_at)} · {e.actor_role} · {e.action}</li>)}</ol>
          <ul className="mt-2 space-y-1">{(files ?? []).filter(f => f.complaint_id === c.id).map(f => <li key={f.id}><a className="text-ink underline" href={`/api/order-complaints/evidence/${f.id}`} target="_blank" rel="noopener noreferrer">{f.mime === 'application/pdf' ? 'PDF' : 'Изображение'} ({Math.round(f.bytes / 1024)} KB)</a></li>)}</ul>
          <EvidenceUpload complaintId={c.id} />
          <div className="mt-4"><ActionForm endpoint={`/api/admin/order-complaints/${c.id}/decide`} submit="Запиши решение" success="Решението е записано." fields={[
            { name: 'response', label: 'Решение (поне 10 знака)', type: 'textarea', required: true, max: 3000 }, { name: 'close', label: 'Приключи случая', type: 'checkbox' }]} /></div>
        </li>))}
      </ul>
    </div>
  )
}
