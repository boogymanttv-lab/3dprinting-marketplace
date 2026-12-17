import { createClient } from '@/lib/supabase/server'
import { ruleEnabled } from '@/lib/foundation/rules'
import { ActionForm } from '@/components/legal/ActionForm'
import { EvidenceUpload } from './EvidenceUpload'
import { COMPLAINT_CATEGORIES, COMPLAINT_STATUS } from '@/lib/foundation/order-complaints'

const ACTION: Record<string, string> = { submitted: 'Рекламацията е подадена', responded: 'Отговор от производителя', reminded: 'Напомняне към производителя (вътрешна цел 48 ч)', escalated: 'Насочена към администратор',
  closed: 'Приключена от купувача', admin_decision: 'Решение на администратор', evidence_added: 'Добавено доказателство' }
const when = (v: string) => new Date(v).toLocaleString('bg-BG', { dateStyle: 'short', timeStyle: 'short' })

/** D51: complaint block of an order, for the buyer (my-orders) or the shop owner (orders). Not rendered while the rule is off. Reads go through RLS with the session client:
 *  a user only ever gets their own complaints. The 48 h / 72 h figures are internal targets and are described as such. */
export async function OrderComplaintSection({ orderId, party }: { orderId: string; party: 'buyer' | 'seller' }) {
  if (!(await ruleEnabled('order_complaints'))) return null
  const supabase = await createClient()
  const { data: list } = await supabase.from('order_complaints').select('id, category, body, status, response, admin_response, created_at, resolution').eq('order_id', orderId).order('created_at', { ascending: false })
  const ids = (list ?? []).map(c => c.id)
  const [{ data: events }, { data: files }] = ids.length ? await Promise.all([
    supabase.from('order_complaint_events').select('id, complaint_id, actor_role, action, note, created_at').in('complaint_id', ids).order('created_at'),
    supabase.from('order_complaint_evidence').select('id, complaint_id, uploader_role, mime, bytes, created_at').in('complaint_id', ids).order('created_at')]) : [{ data: [] }, { data: [] }]
  const hasOpen = (list ?? []).some(c => c.status !== 'closed')
  return (
    <section aria-label="Рекламация" className="mt-6 rounded-xl border border-line bg-white p-5">
      <h3 className="mb-1 text-base font-semibold text-ink">Рекламация</h3>
      <p className="mb-3 text-xs text-muted">Сроковете за отговор (48 ч напомняне, 72 ч към администратор) са вътрешни цели на платформата и не ограничават правата ти по закон.</p>
      {party === 'buyer' && !hasOpen && <ActionForm endpoint="/api/order-complaints" submit="Подай рекламация" success="Рекламацията е подадена. Производителят е уведомен." fixed={{ order_id: orderId }} fields={[
        { name: 'category', label: 'Причина', type: 'select', required: true, options: Object.entries(COMPLAINT_CATEGORIES) as [string, string][] },
        { name: 'body', label: 'Опиши проблема (поне 10 знака)', type: 'textarea', required: true, max: 3000 }]} />}
      {(list ?? []).length === 0 && party === 'seller' && <p className="text-sm text-muted">Няма рекламации по тази поръчка.</p>}
      <ul className="space-y-5">
        {(list ?? []).map(c => (
          <li key={c.id} className="rounded-lg border border-line p-4 text-sm">
            <p className="flex flex-wrap justify-between gap-2"><span className="font-medium text-ink">{COMPLAINT_CATEGORIES[c.category as keyof typeof COMPLAINT_CATEGORIES] ?? c.category}</span><span className="text-muted">{COMPLAINT_STATUS[c.status] ?? c.status} · {when(c.created_at)}</span></p>
            <p className="mt-2 whitespace-pre-wrap text-ink">{c.body}</p>
            {c.response && <p className="mt-2 whitespace-pre-wrap text-ink"><span className="text-muted">Отговор на производителя: </span>{c.response}</p>}
            {c.admin_response && <p className="mt-2 whitespace-pre-wrap text-ink"><span className="text-muted">Решение на администратор: </span>{c.admin_response}</p>}
            <h4 className="mb-1 mt-4 text-xs font-medium uppercase tracking-wide text-muted">История</h4>
            <ol className="space-y-1 text-muted">{(events ?? []).filter(e => e.complaint_id === c.id).map(e => <li key={e.id}>{when(e.created_at)} · {ACTION[e.action] ?? e.action}</li>)}</ol>
            {(files ?? []).filter(f => f.complaint_id === c.id).length > 0 && <>
              <h4 className="mb-1 mt-4 text-xs font-medium uppercase tracking-wide text-muted">Доказателства</h4>
              <ul className="space-y-1">{(files ?? []).filter(f => f.complaint_id === c.id).map(f => <li key={f.id}><a className="text-ink underline" href={`/api/order-complaints/evidence/${f.id}`} target="_blank" rel="noopener noreferrer">{f.mime === 'application/pdf' ? 'PDF' : 'Изображение'} ({Math.round(f.bytes / 1024)} KB) · {f.uploader_role === 'buyer' ? 'купувач' : f.uploader_role === 'seller' ? 'производител' : 'администратор'}</a></li>)}</ul></>}
            {c.status !== 'closed' && <EvidenceUpload complaintId={c.id} />}
            {party === 'seller' && (c.status === 'open' || c.status === 'escalated') && <div className="mt-4"><ActionForm endpoint={`/api/order-complaints/${c.id}/respond`} submit="Изпрати отговор" success="Отговорът е изпратен." fields={[{ name: 'response', label: 'Отговор към купувача (поне 10 знака)', type: 'textarea', required: true, max: 3000 }]} /></div>}
            {party === 'buyer' && c.status !== 'closed' && <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <ActionForm endpoint={`/api/order-complaints/${c.id}/close`} submit="Проблемът е решен" success="Рекламацията е приключена." compact fields={[{ name: 'note', label: 'Бележка (по желание)', type: 'textarea', max: 1000 }]} />
              {c.status !== 'escalated' && <ActionForm endpoint={`/api/order-complaints/${c.id}/escalate`} submit="Насочи към администратор" success="Насочена към администратор." compact fields={[{ name: 'reason', label: 'Защо (по желание)', type: 'textarea', max: 1000 }]} />}
            </div>}
          </li>))}
      </ul>
    </section>
  )
}
