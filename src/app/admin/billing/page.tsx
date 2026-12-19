import { redirect } from 'next/navigation'
import Link from 'next/link'
import { getCurrentUserAndRole, hasMinRole } from '@/lib/admin-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { recordAudit } from '@/lib/foundation/audit'
import { documentsWithLines, ledgerRows, totalsOf } from '@/lib/billing/finance-views'
import { eur } from '@/lib/billing/invoice-format'
import { DashboardHeader, StatCard } from '@/components/dashboard/PageHeader'

export const dynamic = 'force-dynamic'

// T6: admin overview. Read-only; issuing is done by the (switched) job, never from here. The access is audited.
export default async function AdminBillingPage() {
  const { user, role } = await getCurrentUserAndRole()
  if (!user || !hasMinRole(role, 'super_admin')) redirect('/admin')
  const admin = createAdminClient()
  const [rows, docs] = await Promise.all([ledgerRows(admin).catch(() => []), documentsWithLines(admin).catch(() => [])])
  await recordAudit({ actorId: user.id, actorRole: role, action: 'admin.read.billing', entityType: 'billing', metadata: { charges: rows.length, documents: docs.length } })
  const t = totalsOf(rows)
  const open = rows.filter(r => r.unreturned_cents > 0 || r.reconcile_needed).slice(0, 50)
  return (
    <div className="max-w-5xl">
      <DashboardHeader title="Комисионни и фактури" description="Само за четене. Издаването върви през отделна задача, изключена по подразбиране." actions={<a href="/api/admin/billing/export" className="text-sm font-medium text-ink underline-offset-4 hover:underline">Счетоводен CSV</a>} />
      <div className="mb-8 grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        <StatCard label="Начислена комисионна" value={eur(t.commission) + ' €'} hint={`${t.charges} плащания`} />
        <StatCard label="Кредит по документи" value={eur(t.credited) + ' €'} />
        <StatCard label="Върната от Stripe" value={eur(t.returned) + ' €'} hint="Потвърдено от Stripe" />
        <StatCard label="Дължима, но невърната" value={eur(t.unreturned) + ' €'} hint={t.reconcile ? `${t.reconcile} за сверяване` : undefined} />
      </div>
      <section aria-labelledby="open" className="mb-8 rounded-xl border border-line bg-white p-5">
        <h2 id="open" className="mb-3 font-semibold text-ink">Невърнати или за сверяване</h2>
        {open.length === 0 ? <p className="text-sm text-muted">Няма.</p> : <ul className="divide-y divide-line text-sm">
          {open.map(r => <li key={r.charge_id} className="flex justify-between gap-3 py-2"><span className="font-mono text-[13px] text-muted">{r.charge_id}</span>
            <span className="tabular-nums text-ink">{eur(r.unreturned_cents)} € {r.reconcile_needed && <span className="text-muted">· сверка</span>}</span></li>)}
        </ul>}
      </section>
      <section aria-labelledby="docs" className="rounded-xl border border-line bg-white p-5">
        <h2 id="docs" className="mb-3 font-semibold text-ink">Документи</h2>
        <Link href="/admin/studio" className="mb-3 block text-sm underline">Плащания и сверяване за AI Studio</Link>
        {docs.length === 0 ? <p className="text-sm text-muted">Няма документи.</p> : <ul className="divide-y divide-line text-sm">
          {docs.slice(0, 100).map(d => <li key={d.id} className="flex justify-between gap-3 py-2"><span><span className="font-medium text-ink">{d.number ?? 'чернова'}</span> <span className="text-muted">· {d.doc_type === 'invoice' ? 'Фактура' : 'Кредитно'} · {d.period_start} – {d.period_end}</span></span>
            <span className="flex items-center gap-3">{d.status === 'issued' && <a href={`/api/billing/documents/${d.id}/pdf`} className="text-[13px] font-medium text-ink underline-offset-4 hover:underline">PDF</a>}<span className="tabular-nums text-ink">{d.status==='draft'?'Очаква счетоводни данни':eur(d.gross_cents)+' €'}</span></span></li>)}
        </ul>}
      </section>
    </div>
  )
}
