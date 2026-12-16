import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { ruleEnabled } from '@/lib/foundation/rules'
import { DashboardHeader } from '@/components/dashboard/PageHeader'
import { ActionForm } from '@/components/legal/ActionForm'

export const dynamic = 'force-dynamic'
const day = (v: string | null) => (v ? v.slice(0, 10) : '—')
const WSTATUS: Record<string, string> = { requested: 'Чака потвърждение', acknowledged: 'Потвърдена', rejected: 'Не е отказ' }
const CSTATUS: Record<string, string> = { open: 'Отворена', answered: 'Отговорена', closed: 'Приключена' }

// R3 (seller side) + R7 (restrictions and notices) + R8 (complaints). Each block is shown only while its own rule is on; the rest is hidden.
export default async function ComplaintsPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login?redirectTo=/dashboard/complaints')
  const { data: shop } = await supabase.from('my_shop').select('id').eq('owner_id', user.id).maybeSingle()
  if (!shop) redirect('/open-shop')
  const [wOn, rOn, cOn] = await Promise.all([ruleEnabled('withdrawal_button'), ruleEnabled('terms_notice'), ruleEnabled('seller_complaints')])
  const [w, r, c] = await Promise.all([
    wOn ? supabase.from('order_withdrawals').select('id, order_id, status, rejected_reason, note, requested_at').order('requested_at', { ascending: false }).limit(50) : { data: [] },
    rOn || cOn ? supabase.from('seller_restrictions').select('id, kind, reason_text, notified_at, effective_at, status').order('notified_at', { ascending: false }).limit(20) : { data: [] },
    cOn ? supabase.from('seller_complaints').select('id, category, subject, status, response, due_at, created_at').order('created_at', { ascending: false }).limit(50) : { data: [] }])
  const none = !wOn && !rOn && !cOn
  return (
    <div className="max-w-3xl">
      <DashboardHeader title="Жалби и заявки" description="Заявки за отказ от поръчки, ограничения и жалби към платформата." />
      {none && <p className="rounded-xl border border-dashed border-line-strong bg-subtle p-6 text-sm text-muted">Няма активни заявки или жалби.</p>}
      {wOn && <section aria-labelledby="w" className="mb-6 rounded-xl border border-line bg-white p-5">
        <h2 id="w" className="mb-3 font-semibold text-ink">Заявки за отказ от поръчка</h2>
        {(w.data ?? []).length === 0 ? <p className="text-sm text-muted">Няма заявки.</p> : <ul className="divide-y divide-line text-sm">
          {(w.data ?? []).map(x => <li key={x.id} className="py-3">
            <p className="flex flex-wrap items-center justify-between gap-2"><span className="font-medium text-ink">Поръчка {x.order_id.slice(0, 8)} <span className="font-normal text-muted">· {day(x.requested_at)}</span></span><span className="text-muted">{WSTATUS[x.status]}</span></p>
            {x.note && <p className="mt-1 text-muted">{x.note}</p>}
            {x.status === 'requested' && <div className="mt-2"><ActionForm endpoint={`/api/seller/withdrawals/${x.id}`} fields={[]} submit="Потвърди получаването" success="Потвърдено." compact /></div>}
          </li>)}
        </ul>}
      </section>}
      {(rOn || cOn) && (r.data ?? []).length > 0 && <section aria-labelledby="r" className="mb-6 rounded-xl border border-line bg-white p-5">
        <h2 id="r" className="mb-3 font-semibold text-ink">Ограничения</h2>
        <ul className="divide-y divide-line text-sm">{(r.data ?? []).map(x => <li key={x.id} className="py-3"><p className="text-ink">{x.reason_text}</p><p className="mt-1 text-muted">Уведомен: {day(x.notified_at)} · в сила от {day(x.effective_at)}{x.status === 'lifted' ? ' · отменено' : ''}</p></li>)}</ul>
      </section>}
      {cOn && <section aria-labelledby="c" className="rounded-xl border border-line bg-white p-5">
        <h2 id="c" className="mb-3 font-semibold text-ink">Жалби към платформата</h2>
        <ActionForm endpoint="/api/seller/complaints" submit="Подай жалба" success="Жалбата е подадена." fields={[
          { name: 'category', label: 'Тема', type: 'select', required: true, options: [['restriction', 'Ограничение'], ['payment', 'Плащания и такси'], ['platform', 'Платформата'], ['other', 'Друго']] },
          { name: 'subject', label: 'Заглавие', required: true, max: 120 }, { name: 'body', label: 'Опиши проблема', type: 'textarea', required: true, max: 3000 }]} />
        <ul className="mt-5 divide-y divide-line text-sm">{(c.data ?? []).map(x => <li key={x.id} className="py-3"><p className="flex justify-between gap-2"><span className="font-medium text-ink">{x.subject}</span><span className="text-muted">{CSTATUS[x.status]}</span></p>
          <p className="text-muted">Подадена {day(x.created_at)} · срок за отговор {day(x.due_at)}</p>{x.response && <p className="mt-1 text-ink">Отговор: {x.response}</p>}</li>)}</ul>
      </section>}
    </div>
  )
}
