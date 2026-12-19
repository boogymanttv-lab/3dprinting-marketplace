import { redirect } from 'next/navigation'
import { getCurrentUserAndRole, hasMinRole } from '@/lib/admin-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { ruleEnabled } from '@/lib/foundation/rules'
import { recordAudit } from '@/lib/foundation/audit'
import { DashboardHeader, StatCard } from '@/components/dashboard/PageHeader'
import { ActionForm } from '@/components/legal/ActionForm'
import { CASE_STATUS, NOTICE_STATE, REASON_LABELS } from '@/lib/foundation/seller-verification'
import Link from 'next/link'
import { SellerVerificationConfig } from '@/components/admin/SellerVerificationConfig'
import { SELLER_DECLARATION_DRAFT } from '@/lib/foundation/seller-declaration-draft'

export const dynamic = 'force-dynamic'
const when = (v: string | null) => (v ? new Date(v).toLocaleString('bg-BG', { dateStyle: 'short', timeStyle: 'short' }) : '—')

/** D52: administrative queue of producer confirmations: reasons, status, deadline and the history of every action. Operators and above; reads are audited. */
export default async function AdminSellerVerificationPage() {
  const { user, role } = await getCurrentUserAndRole()
  if (!user || !hasMinRole(role, 'operator')) redirect('/admin')
  const enabled = await ruleEnabled('seller_confirmation'), formOn = await ruleEnabled('seller_type_form')
  const admin = createAdminClient()
  const { data: versions } = hasMinRole(role, 'super_admin')
    ? await admin.from('legal_declarations').select('id, version, body, active, created_at').eq('kind', 'seller_type').eq('locale', 'bg').order('version', { ascending: false })
    : { data: [] }
  const { data: cases } = enabled ? await admin.from('seller_verification_cases').select('id, shop_id, status, reasons, notified_at, deadline_at, overdue_at, decision_note, notice_state, window_days').in('status', ['awaiting_seller', 'needs_review', 'ready_for_review']).order('overdue_at', { nullsFirst: false }).order('deadline_at', { nullsFirst: false }).limit(100) : { data: [] }
  const ids = (cases ?? []).map(c => c.id)
  const [{ data: events }, { data: shops }] = ids.length ? await Promise.all([
    admin.from('seller_verification_events').select('id, case_id, actor_role, action, note, created_at').in('case_id', ids).order('created_at'),
    admin.from('shops').select('id, name').in('id', [...new Set((cases ?? []).map(c => c.shop_id))])]) : [{ data: [] }, { data: [] }]
  if (enabled) await recordAudit({ actorId: user.id, actorRole: role, action: 'admin.read.seller_verification', entityType: 'seller_verification', metadata: { count: cases?.length ?? 0 } })
  const name = (id: string) => (shops ?? []).find(s => s.id === id)?.name ?? 'Магазин'
  return (
    <div className="max-w-4xl">
      <DashboardHeader title="Потвърждение на производители" description="Срокът се брои от официалното уведомяване. Изтеклият срок е само сигнал: нищо не се ограничава автоматично. Статутът не се определя само по типа в Stripe." />
      <p className="mb-4 text-sm"><Link href="/admin/sellers" className="font-medium text-ink underline">Производители, типове и декларации</Link></p>
      {hasMinRole(role, 'super_admin') && <SellerVerificationConfig versions={versions ?? []} formOn={formOn} confirmationOn={enabled} onboardingOn={await ruleEnabled('require_seller_declaration')} draft={SELLER_DECLARATION_DRAFT} />}
      <div className="mb-5 grid gap-3 sm:grid-cols-2"><StatCard label="Заредени отворени случаи" value={enabled?(cases??[]).length:"—"} hint="До 100 случая"/><StatCard label="Просрочени" value={enabled?(cases??[]).filter(c=>c.overdue_at).length:"—"} hint="Сред заредените случаи"/></div>
      {!enabled && <p className="rounded-xl border border-line bg-white p-5 text-sm text-muted">Правилото „seller_confirmation“ е изключено — процедурата не е активна.</p>}
      {enabled && !formOn && <p className="mb-4 rounded-xl border border-line bg-white p-4 text-sm text-muted">Формата за тип производител (правило „seller_type_form“) е изключена: уведомяване не може да се стартира, защото производителят няма къде да отговори.</p>}
      {enabled && formOn && hasMinRole(role, 'super_admin') && <section className="mb-6 rounded-xl border border-line bg-white p-5"><h2 className="mb-2 font-semibold text-ink">Официално уведомяване</h2>
        <p className="mb-3 text-sm text-muted">Стартира случай и изпраща известие на до 50 производители, които още нямат потвърден статут и отворен случай. Повторно натискане не дублира.</p>
        <ActionForm endpoint="/api/admin/seller-verification/notify" submit="Уведоми производителите" success="Уведомяването е стартирано." fields={[{ name: 'confirm', label: 'Напиши NOTIFY за потвърждение', required: true }]} /></section>}
      {enabled && (cases ?? []).length === 0 && <p className="rounded-xl border border-line bg-white p-5 text-sm text-muted">Няма отворени случаи.</p>}
      <ul className="space-y-5">{(cases ?? []).map(c => (
        <li key={c.id} className="rounded-2xl border border-line bg-white p-5 text-sm shadow-sm">
          <p className="flex flex-wrap justify-between gap-2"><span className="font-medium text-ink">{name(c.shop_id)} · {CASE_STATUS[c.status] ?? c.status}</span><span className={c.overdue_at ? 'text-danger' : 'text-muted'}>{c.deadline_at ? `срок до ${when(c.deadline_at)}${c.overdue_at ? ' (изтекъл)' : ''}` : 'срокът още не тече'}</span></p>
          <p className="mt-1 text-muted">{NOTICE_STATE[c.notice_state] ?? c.notice_state}{c.notified_at ? ` · начало ${when(c.notified_at)}` : ''}</p>
          <p className="mt-2 text-muted">Причини: {c.reasons.length ? c.reasons.map((r: string) => REASON_LABELS[r] ?? r).join('; ') : 'няма — готов за потвърждение'}</p>
          <ol className="mt-3 space-y-1 text-muted">{(events ?? []).filter(e => e.case_id === c.id).map(e => <li key={e.id}>{when(e.created_at)} · {e.actor_role} · {e.action}{e.note ? ` — ${e.note}` : ''}</li>)}</ol>
          <div className="mt-4"><ActionForm endpoint={`/api/admin/seller-verification/${c.id}/decide`} submit="Запиши" success="Записано." fields={[
            { name: 'decision', label: 'Решение', type: 'select', required: true, options: [['confirm', 'Потвърди статута'], ['request_info', 'Поискай информация'], ['close', 'Приключи без потвърждение'], ['resend_notice', 'Изпрати известието отново (само при недоставено)'], ['resolve_notice_conflict', 'Прегледах противоречивата доставка (запис в историята)']] },
            { name: 'note', label: 'Бележка (задължителна освен при потвърждение; поне 10 знака)', type: 'textarea', max: 1000 }]} /></div>
        </li>))}
      </ul>
    </div>
  )
}
