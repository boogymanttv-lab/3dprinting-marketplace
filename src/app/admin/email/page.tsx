import { redirect } from 'next/navigation'
import { getCurrentUserAndRole } from '@/lib/admin-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { EmailComposer } from './EmailComposer'

import { DashboardHeader } from '@/components/dashboard/PageHeader'

export const dynamic = 'force-dynamic'

export default async function AdminEmailPage() {
  const { user, role } = await getCurrentUserAndRole()
  if (!user) redirect('/login?redirectTo=/admin/email')
  if (role !== 'super_admin') redirect('/admin')

  const admin = createAdminClient()
  const [profilesResult, shopsResult, marketing, total, history] = await Promise.all([
    admin.from('profiles').select('id, email').eq('is_deactivated', false).not('email', 'is', null),
    admin.from('shops').select('owner_id'),
    admin.rpc('marketing_recipients'),
    admin.from('profiles').select('id', { count: 'exact', head: true }),
    admin.from('consent_records').select('subject_id, decision').eq('purpose', 'marketing_email')
      .not('subject_id', 'is', null).order('id', { ascending: false }),
  ])

  const available = !profilesResult.error && !shopsResult.error && !marketing.error
  const profiles = profilesResult.data
  const shops = shopsResult.data
  const decisions = new Map<string, string>()
  for (const row of history.data ?? []) {
    if (row.subject_id && !decisions.has(row.subject_id)) decisions.set(row.subject_id, row.decision)
  }
  const historyAvailable = !history.error && (history.data?.length ?? 0) < 1000 && total.count !== null
  const withdrawn = [...decisions.values()].filter(decision => decision === 'withdrawn').length
  const permitted = new Set((marketing.data ?? []).map((p: { user_id: string }) => p.user_id))
  const eligible = (available ? profiles ?? [] : []).filter(p => permitted.has(p.id))
  const owners = new Set((shops ?? []).map(s => s.owner_id))
  const allCount = new Set(eligible.map(p => p.email)).size
  const sellersCount = new Set(eligible.filter(p => owners.has(p.id)).map(p => p.email)).size

  const buyersCount = new Set(eligible.filter(p => !owners.has(p.id)).map(p => p.email)).size

  return (
    <div>
      <DashboardHeader title="Масов имейл" description={<>
          Маркетингово съобщение само до хората, които са се съгласили да получават такива (с връзка за отписване). Първо прати тест на себе си.
        </>} />
      <p className="mb-3 text-sm text-muted">
        Регистрирани профили: {total.count ?? 'няма данни'} · Допустими адреси: {available ? allCount : 'няма данни'} ·
        Отписани: {historyAvailable ? withdrawn : 'няма данни'} ·
        Без документиран избор: {historyAvailable ? Math.max(0, total.count! - decisions.size) : 'няма данни'}
      </p>
      {!available && <p role="status" className="mb-4 text-sm text-danger">Допустимите получатели не могат да бъдат проверени. Можеш да изпратиш тест до себе си.</p>}
      <EmailComposer allCount={allCount} sellersCount={sellersCount} buyersCount={buyersCount} />
    </div>
  )
}
