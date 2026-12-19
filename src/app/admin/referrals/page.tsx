import { redirect } from 'next/navigation'
import { getCurrentUserAndRole, hasMinRole } from '@/lib/admin-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { DashboardHeader } from '@/components/dashboard/PageHeader'
import type { ReferralOverview } from '@/lib/referrals'

export const dynamic = 'force-dynamic'
export const metadata = { robots: { index: false, follow: false } }
export default async function AdminReferrals() {
  const { user, role } = await getCurrentUserAndRole()
  if (!user || !hasMinRole(role, 'operator')) redirect('/admin')
  const { data, error } = await createAdminClient().rpc('growth_referral_admin')
  const stats = error ? null : data as ReferralOverview
  const labels = [['visits','Посещения'], ['registrations','Регистрации'], ['confirmed','Потвърдени'], ['shops','Магазини'], ['publicShops','Публични магазини']] as const
  return <div className="max-w-5xl space-y-6"><DashboardHeader title="Реферална програма" description="Обобщена статистика без данни за поканените потребители." />
    {!stats ? <p className="text-muted">Статистиката временно не е достъпна.</p> : <>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{labels.map(([key,label]) => <div key={key} className="rounded-xl border border-line p-4"><p className="text-sm text-muted">{label}</p><strong className="text-2xl">{stats.total[key]}</strong></div>)}</div>
      <section className="space-y-3"><h2 className="text-xl font-semibold">Най-активни източници</h2>
        <p className="text-sm text-muted">До 100 източника по отчетени посещения. Сигналите изискват преглед и не доказват злоупотреба.</p>
        <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr className="border-b border-line"><th>Код</th><th>Посещения</th><th>Регистрации</th><th>Магазини</th><th>Сигнали</th></tr></thead>
          <tbody>{stats.sources.map(s => <tr key={s.code} className="border-b border-line"><td className="py-2">…{s.code.slice(-8)} {!s.enabled && '(спрян)'}</td>
            <td>{s.summary.visits}</td><td>{s.summary.registrations}</td><td>{s.summary.shops}</td>
            <td>{[s.capped && 'Праг посещения', s.rapid && 'Бързи регистрации'].filter(Boolean).join(' · ') || '—'}</td></tr>)}</tbody></table></div>
      </section></>}
  </div>
}
