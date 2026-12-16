import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { documentsWithLines, ledgerRows, totalsOf } from '@/lib/billing/finance-views'
import { eur } from '@/lib/billing/invoice-format'
import { DashboardHeader, StatCard } from '@/components/dashboard/PageHeader'

export const dynamic = 'force-dynamic'

// T5: the seller's commission breakdown. "Върната от Stripe" is what Stripe reported as really returned; "Дължима, но невърната" is credited on
// documents but not (yet) returned by Stripe. Nothing here pays or refunds anything.
export default async function InvoicesPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login?redirectTo=/dashboard/invoices')
  const { data: shop } = await supabase.from('my_shop').select('id').eq('owner_id', user.id).maybeSingle()
  if (!shop) redirect('/open-shop')
  const admin = createAdminClient()
  const [rows, docs] = await Promise.all([ledgerRows(admin, shop.id).catch(() => []), documentsWithLines(admin, { shopId: shop.id, issuedOnly: true }).catch(() => [])])
  const t = totalsOf(rows)
  return (
    <div className="max-w-5xl">
      <DashboardHeader title="Комисионни и документи" description="Комисионна по картови плащания, корекции при връщане и издадени фактури." actions={docs.length ? <a href="/api/dashboard/invoices/export" className="text-sm font-medium text-ink underline-offset-4 hover:underline">Изтегли CSV</a> : undefined} />
      <div className="mb-8 grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        <StatCard label="Начислена комисионна" value={eur(t.commission) + ' €'} hint={`${t.charges} картови плащания`} />
        <StatCard label="Кредит по документи" value={eur(t.credited) + ' €'} hint="Намаление във фактурите при връщане" />
        <StatCard label="Върната от Stripe" value={eur(t.returned) + ' €'} hint="Само потвърдено от Stripe" />
        <StatCard label="Дължима, но невърната" value={eur(t.unreturned) + ' €'} hint="Кредитирана, още не върната от Stripe" />
      </div>
      {t.charges === 0 && <p className="mb-8 rounded-xl border border-dashed border-line-strong bg-subtle p-6 text-sm text-muted">Още няма отчетени картови плащания.</p>}
      <section aria-labelledby="docs" className="rounded-xl border border-line bg-white p-5">
        <h2 id="docs" className="mb-3 font-semibold text-ink">Издадени документи</h2>
        {docs.length === 0 ? <p className="text-sm text-muted">Няма издадени документи.</p> : (
          <ul className="divide-y divide-line text-sm">
            {docs.map(d => <li key={d.id} className="flex items-center justify-between gap-3 py-3">
              <span><span className="font-medium text-ink">{d.number}</span> <span className="text-muted">· {d.doc_type === 'invoice' ? 'Фактура' : 'Кредитно известие'}{d.related_number ? ` към ${d.related_number}` : ''} · {d.period_start} – {d.period_end}</span></span>
              <span className="flex items-center gap-3"><a href={`/api/billing/documents/${d.id}/pdf`} className="text-[13px] font-medium text-ink underline-offset-4 hover:underline">PDF</a><span className="font-semibold tabular-nums text-ink">{eur(d.gross_cents)} €</span></span>
            </li>)}
          </ul>)}
      </section>
      <p className="mt-6 text-[13px] text-muted">Фирмените данни за документите са в <Link href="/dashboard/settings" className="font-medium text-ink underline-offset-4 hover:underline">Настройки → Фирма</Link>.</p>
    </div>
  )
}
