import { redirect } from 'next/navigation'
import { getCurrentUserAndRole } from '@/lib/admin-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { DashboardHeader } from '@/components/dashboard/PageHeader'
import { CommunicationComposer } from './CommunicationComposer'
import { EmailComposer, type Campaign, type Recipient } from './EmailComposer'

export const dynamic = 'force-dynamic'

export default async function AdminEmailPage() {
  const { user, role } = await getCurrentUserAndRole()
  if (!user) redirect('/login?redirectTo=/admin/email')
  if (role !== 'super_admin') redirect('/admin')
  const db = createAdminClient()
  const [all, sellers, buyers, total, history, consent] = await Promise.all([
    db.rpc('marketing_campaign_audience', { p_audience: 'all' }),
    db.rpc('marketing_campaign_audience', { p_audience: 'sellers' }),
    db.rpc('marketing_campaign_audience', { p_audience: 'buyers' }),
    db.from('profiles').select('id', { count: 'exact', head: true }),
    db.rpc('marketing_campaign_history'),
    db.from('consent_records').select('subject_id, decision', { count: 'exact' }).eq('purpose', 'marketing_email')
      .not('subject_id', 'is', null).order('id', { ascending: false }),
  ])
  const ready = !all.error && !sellers.error && !buyers.error && !history.error &&
    Array.isArray(all.data) && Array.isArray(sellers.data) && Array.isArray(buyers.data)
  const recipients = (ready ? all.data : []) as Recipient[]
  const latest = new Map<string, string>()
  for (const row of consent.data ?? []) if (row.subject_id && !latest.has(row.subject_id)) latest.set(row.subject_id, row.decision)
  const complete = !consent.error && consent.count === consent.data?.length && total.count !== null
  const withdrawn = [...latest.values()].filter(x => x === 'withdrawn').length
  return <div>
    <DashboardHeader title="Комуникации" description="Служебни уведомления, съобщения в платформата и отделни маркетингови кампании." />
    <CommunicationComposer />
    <h2 className="mt-8 text-xl font-semibold">Маркетингови имейли</h2>
    <p className="mb-4 text-sm text-muted">
      Регистрирани: {total.count ?? 'няма данни'} · Допустими: {ready ? recipients.length : 'няма данни'} ·
      Отписани: {complete ? withdrawn : 'няма данни'} · Без документиран избор: {complete ? Math.max(0, total.count! - latest.size) : 'няма данни'}
    </p>
    {!ready && <p role="status" className="mb-4 text-danger">Кампаниите не са достъпни. Провери конфигурацията на маркетинговата опашка.</p>}
    <EmailComposer recipients={recipients} sellerIds={(ready ? sellers.data : []).map((r: Recipient) => r.id)}
      buyerIds={(ready ? buyers.data : []).map((r: Recipient) => r.id)} history={(history.data ?? []) as Campaign[]}
      ready={ready} queueEnabled={process.env.PRINTINGBG_MARKETING_MAIL === 'on' && process.env.PRINTINGBG_EMAIL_BUDGET === 'on'} />
  </div>
}
