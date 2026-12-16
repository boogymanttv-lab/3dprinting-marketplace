import { redirect } from 'next/navigation'
import { getCurrentUserAndRole } from '@/lib/admin-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { financialHealth } from '@/lib/billing/health'
import { DashboardHeader } from '@/components/dashboard/PageHeader'

export const dynamic = 'force-dynamic'

const LABEL = { healthy: 'Здраво', warning: 'Внимание', critical: 'Критично', unavailable: 'Недостъпно' } as const

// Mission 005I-C: read-only financial health for the super admin. Counts and ages only (no addresses, amounts or payloads); nothing here changes data.
export default async function AdminHealthPage() {
  const { user, role } = await getCurrentUserAndRole()
  if (!user) redirect('/login?redirectTo=/admin/health')
  if (role !== 'super_admin') redirect('/admin')
  const report = await financialHealth(createAdminClient())
  return (
    <div>
      <DashboardHeader title="Финансово здраве" description="Само агрегирани показатели. Данните се четат при отваряне на страницата." />
      <p style={{ fontWeight: 700, margin: '16px 0' }}>Състояние: {LABEL[report.status]}</p>
      {report.issues.length === 0 ? <p>Няма открити проблеми.</p> : (
        <ul>{report.issues.map(i => <li key={i.code}><strong>{i.level === 'critical' ? 'Критично' : 'Внимание'}</strong>: {i.code} — {i.detail}</li>)}</ul>
      )}
      <h3 style={{ marginTop: 24 }}>Показатели</h3>
      <ul>{Object.entries(report.counts).map(([k, v]) => <li key={k}>{k}: {v}</li>)}</ul>
    </div>
  )
}
