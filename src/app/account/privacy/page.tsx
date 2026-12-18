import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { ruleEnabled } from '@/lib/foundation/rules'
import { PRIVACY_KINDS, PRIVACY_LABELS } from '@/lib/foundation/privacy'
import { DashboardHeader } from '@/components/dashboard/PageHeader'
import { ActionForm } from '@/components/legal/ActionForm'
import { CookieSettingsButton } from '@/components/CookieConsent'
import { MarketingToggle } from '@/components/legal/PrivacyClient'

export const dynamic = 'force-dynamic'
const STATUS: Record<string, string> = { received: 'Получена', in_progress: 'В обработка', extended: 'Срокът е удължен', completed: 'Приключена', rejected: 'Отхвърлена' }
// G2/G3/G4/G7 for the signed-in person: marketing choice (always available), own-data download and requests (while the privacy flow is on).
export default async function AccountPrivacyPage({ searchParams }: { searchParams: Promise<{ marketing?: string }> }) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login?redirectTo=/account/privacy')
  const retryMarketing = (await searchParams).marketing === 'retry'
  const flow = await ruleEnabled('privacy_requests')
  const [{ data: last }, { data: reqs }] = await Promise.all([
    supabase.from('consent_records').select('decision').eq('subject_id', user.id).eq('purpose', 'marketing_email').order('id', { ascending: false }).limit(1),
    flow ? supabase.from('privacy_requests').select('id, kind, status, due_at, extended_until, decision, created_at').order('created_at', { ascending: false }).limit(20) : Promise.resolve({ data: [] })])
  const card = 'mb-6 rounded-xl border border-line bg-white p-5'
  return (
    <div className="max-w-3xl">
      <DashboardHeader title="Поверителност" description="Твоите данни и избори." />
      <section className={card}><CookieSettingsButton /></section>
      {retryMarketing && <p role="status" className="mb-3 text-sm text-muted">Акаунтът е потвърден. Изборът за маркетингови имейли може да се запише оттук.</p>}
      <section className={card}><h2 className="mb-3 font-semibold text-ink">Маркетингови имейли</h2><MarketingToggle initial={last?.[0]?.decision === 'granted'} />
        <p className="mt-2 text-xs text-muted">По подразбиране не получаваш такива. Поръчки, плащания и известия за акаунта не зависят от този избор.</p></section>
      {flow && <>
        <section className={card}><h2 className="mb-2 font-semibold text-ink">Изтегли данните си</h2><p className="mb-3 text-sm text-muted">JSON файл с твоите данни: профил, адреси, обяви, твоите поръчки, съобщения, отзиви и съгласия. Без чужди лични данни.</p>
          <a href="/api/account/privacy/export" className="inline-block rounded-lg bg-ink px-4 py-2 text-sm font-medium text-white">Изтегли</a></section>
        <section className={card}><h2 className="mb-3 font-semibold text-ink">Заявка за твоите данни</h2>
          <ActionForm endpoint="/api/account/privacy" submit="Подай заявка" success="Заявката е получена." fields={[
            { name: 'kind', label: 'Вид', type: 'select', required: true, options: PRIVACY_KINDS.map(k => [k, PRIVACY_LABELS[k]] as [string, string]) },
            { name: 'note', label: 'Пояснение (по желание)', type: 'textarea', max: 1000 }]} />
          <p className="mt-3 text-xs text-muted">Изтриването не е мигновено: проверяваме неприключени поръчки, абонаменти и фактури. Финансовите записи се пазят за законния срок.</p>
          <ul className="mt-4 divide-y divide-line text-sm">{(reqs ?? []).map(r => <li key={r.id} className="py-2 text-muted"><span className="text-ink">{PRIVACY_LABELS[r.kind as keyof typeof PRIVACY_LABELS]}</span> · {STATUS[r.status] ?? r.status} · срок {String(r.extended_until ?? r.due_at).slice(0, 10)}{r.decision ? <span className="block text-ink">{r.decision}</span> : null}</li>)}</ul></section></>}
    </div>
  )
}
