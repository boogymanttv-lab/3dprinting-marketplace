import { verifyUnsubscribeToken } from '@/lib/foundation/privacy'
import { UnsubscribeButton } from '@/components/legal/PrivacyClient'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Отписване', robots: { index: false } }
// G2: GET only shows the page; the change is made by the button (POST), so mail scanners opening the link cannot unsubscribe anyone.
export default async function UnsubscribePage({ searchParams }: { searchParams: Promise<{ t?: string }> }) {
  const { t } = await searchParams
  const valid = verifyUnsubscribeToken(t) !== null
  return <main className="mx-auto max-w-md px-4 py-16"><h1 className="mb-3 text-2xl font-semibold text-ink">Отписване от маркетингови съобщения</h1>
    {valid ? <><p className="mb-4 text-sm text-muted">Поръчките, плащанията и важните известия за акаунта ти продължават да се изпращат.</p><UnsubscribeButton token={t!} /></>
      : <p className="text-sm text-muted">Връзката е невалидна. Можеш да промениш избора си от „Профил → Поверителност“.</p>}</main>
}
