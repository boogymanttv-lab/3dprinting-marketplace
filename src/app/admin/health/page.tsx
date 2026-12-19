import { redirect } from 'next/navigation'
import { getCurrentUserAndRole } from '@/lib/admin-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { financialHealth } from '@/lib/billing/health'
import { DashboardHeader, StatCard } from '@/components/dashboard/PageHeader'

export const dynamic = 'force-dynamic'

const LABEL = { healthy: 'Здраво', warning: 'Внимание', critical: 'Критично', unavailable: 'Недостъпно' } as const

// Mission 005I-C: read-only financial health for the super admin. Counts and ages only (no addresses, amounts or payloads); nothing here changes data.
export default async function AdminHealthPage() {
  const { user, role } = await getCurrentUserAndRole()
  if (!user) redirect('/login?redirectTo=/admin/health')
  if (role !== 'super_admin') redirect('/admin')
  const report = await financialHealth(createAdminClient())
  const labels:Record<string,string> = {
    plan_pending:'Чакащи известия за планове',plan_failed_24h:'Неуспешни известия за планове · 24 ч.',
    order_pending:'Чакащи имейли за поръчки',order_failed_24h:'Неуспешни имейли за поръчки · 24 ч.',
    subscriptions:'Абонаменти',reconcile_due:'За сверяване',stale:'Изтекли без обновяване',inconsistent:'Несъответствия',
    checkout_pending:'Чакащи плащания',legal_mail_pending:'Чакащи договорни имейли',legal_mail_sent_today:'Изпратени днес',
    complaints_escalated:'Ескалирани рекламации',verification_open:'Отворени проверки',verification_overdue:'Просрочени проверки'
  }
  const tone=report.status==='critical'?'border-red-200 bg-red-50 text-red-800':report.status==='warning'?'border-amber-200 bg-amber-50 text-amber-900':report.status==='healthy'?'border-emerald-200 bg-emerald-50 text-emerald-800':'border-line bg-subtle text-muted'
  return <main className="space-y-6">
    <DashboardHeader title="Финансово здраве" description="Агрегирани показатели, обновени при отваряне на страницата."/>
    <section className={'rounded-2xl border p-5 '+tone}><p className="text-sm font-medium">Общо състояние</p><h2 className="mt-1 text-2xl font-semibold">{LABEL[report.status]}</h2></section>
    <section className="rounded-2xl border border-line bg-white p-5 shadow-sm"><h2 className="mb-3 text-lg font-semibold">Сигнали</h2>
      {report.issues.length===0?<p className="text-sm text-muted">{report.status==='unavailable'?'Показателите са недостъпни.':'Няма открити проблеми.'}</p>:
        <ul className="divide-y divide-line">{report.issues.map(i=><li key={i.code} className="flex flex-wrap gap-2 py-3 text-sm"><span className={'rounded-full px-3 py-1 text-xs font-semibold '+(i.level==='critical'?'bg-red-50 text-red-800':'bg-amber-50 text-amber-900')}>{i.level==='critical'?'Критично':'Внимание'}</span><span className="font-medium">{i.code}</span><span className="text-muted">{i.detail}</span></li>)}</ul>}
    </section>
    <section><h2 className="mb-3 text-lg font-semibold">Показатели</h2>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{Object.entries(report.counts).map(([k,v])=><StatCard key={k} label={labels[k]??k} value={v??'—'}/>)}</div>
    </section>
  </main>
}
