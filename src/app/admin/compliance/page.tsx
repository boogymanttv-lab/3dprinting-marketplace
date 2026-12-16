import { redirect } from 'next/navigation'
import { getCurrentUserAndRole, hasMinRole } from '@/lib/admin-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { recordAudit } from '@/lib/foundation/audit'
import { DashboardHeader } from '@/components/dashboard/PageHeader'
import { ActionForm } from '@/components/legal/ActionForm'

export const dynamic = 'force-dynamic'
// R7 + R8: terms notices, reasoned restrictions, seller complaints. Notice periods come from legal_rules (unconfirmed placeholders); a shorter
// period needs a written exception. Nothing here hides, suspends or limits a shop: it records the decision and notifies the seller.
export default async function AdminCompliancePage() {
  const { user, role } = await getCurrentUserAndRole()
  if (!user || !hasMinRole(role, 'operator')) redirect('/admin')
  const admin = createAdminClient()
  const [{ data: complaints }, { data: restrictions }, { data: docs }, { data: shops }, { data: notices }] = await Promise.all([
    admin.from('seller_complaints').select('id, subject, body, status, due_at, response, shop:shops(name)').order('created_at', { ascending: false }).limit(50),
    admin.from('seller_restrictions').select('id, kind, reason_text, effective_at, status, shop:shops(name)').order('created_at', { ascending: false }).limit(30),
    admin.from('legal_documents').select('id, title, version').eq('status', 'published').order('published_at', { ascending: false }).limit(20),
    admin.from('shops').select('id, name').order('name').limit(500),
    admin.from('terms_notices').select('id, effective_at, exception_reason, doc:legal_documents(title, version)').order('notice_sent_at', { ascending: false }).limit(10)])
  await recordAudit({ actorId: user.id, actorRole: role, action: 'admin.read.compliance', entityType: 'compliance', metadata: { complaints: complaints?.length ?? 0 } })
  const one = <T,>(v: T | T[] | null) => (Array.isArray(v) ? v[0] : v)
  const card = 'mb-6 rounded-xl border border-line bg-white p-5'
  return (
    <div className="max-w-4xl">
      <DashboardHeader title="Условия, ограничения и жалби" description="Записва се и се уведомява; нищо не се прилага автоматично." />
      <section className={card}><h2 className="mb-3 font-semibold text-ink">Жалби на производители</h2>
        {(complaints ?? []).length === 0 ? <p className="text-sm text-muted">Няма жалби.</p> : <ul className="divide-y divide-line text-sm">{(complaints ?? []).map(c => <li key={c.id} className="py-3">
          <p className="flex flex-wrap justify-between gap-2"><span className="font-medium text-ink">{c.subject} · {one(c.shop)?.name}</span><span className="text-muted">{c.status} · срок {c.due_at.slice(0, 10)}</span></p>
          <p className="mt-1 whitespace-pre-wrap text-muted">{c.body}</p>
          {c.response ? <p className="mt-1 text-ink">Отговор: {c.response}</p> : <div className="mt-2"><ActionForm endpoint={`/api/admin/complaints/${c.id}`} method="PATCH" submit="Отговори" success="Отговорът е изпратен." compact fields={[{ name: 'response', label: 'Отговор', type: 'textarea', required: true, max: 3000 }]} /></div>}
        </li>)}</ul>}
      </section>
      <section className={card}><h2 className="mb-3 font-semibold text-ink">Мотивирано ограничение</h2>
        <ActionForm endpoint="/api/admin/restrictions" submit="Запиши и уведоми" success="Записано. Производителят е уведомен." fields={[
          { name: 'shop_id', label: 'Магазин', type: 'select', required: true, options: (shops ?? []).map(s => [s.id, s.name] as [string, string]) },
          { name: 'kind', label: 'Вид', type: 'select', required: true, options: [['listing_limit', 'Лимит на обяви'], ['visibility_reduced', 'Намалена видимост'], ['suspension', 'Спиране'], ['other', 'Друго']] },
          { name: 'reason_code', label: 'Код на причината (малки букви и _)', required: true, max: 40 },
          { name: 'reason_text', label: 'Мотиви (поне 20 знака)', type: 'textarea', required: true, max: 2000 },
          { name: 'days', label: 'Срок на предизвестие (дни)', type: 'number', required: true },
          { name: 'exception', label: 'Писмено изключение при по-кратък срок (по желание)', type: 'textarea', max: 500 }]} />
        <ul className="mt-4 divide-y divide-line text-sm">{(restrictions ?? []).map(r => <li key={r.id} className="py-2 text-muted"><span className="text-ink">{one(r.shop)?.name}</span> · {r.kind} · в сила от {r.effective_at.slice(0, 10)} · {r.status}</li>)}</ul>
      </section>
      <section className={card}><h2 className="mb-3 font-semibold text-ink">Известие за версия на условия</h2>
        <ActionForm endpoint="/api/admin/terms-notices" submit="Изпрати известие" success="Известията са поставени за изпращане." fields={[
          { name: 'document_id', label: 'Публикуван документ', type: 'select', required: true, options: (docs ?? []).map(d => [d.id, `${d.title} v${d.version}`] as [string, string]) },
          { name: 'days', label: 'Срок до влизане в сила (дни)', type: 'number', required: true },
          { name: 'exception', label: 'Писмено изключение при по-кратък срок (по желание)', type: 'textarea', max: 500 }]} />
        <ul className="mt-4 divide-y divide-line text-sm">{(notices ?? []).map(n => <li key={n.id} className="py-2 text-muted">{one(n.doc)?.title} v{one(n.doc)?.version} · в сила от {n.effective_at.slice(0, 10)}{n.exception_reason ? ' · с изключение' : ''}</li>)}</ul>
      </section>
    </div>
  )
}
