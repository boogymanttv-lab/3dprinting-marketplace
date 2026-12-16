import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { DashboardHeader } from '@/components/dashboard/PageHeader'
import { formatDate } from '@/lib/utils'

export const dynamic = 'force-dynamic'
export const metadata = { robots: { index: false, follow: false } }

const TYPE_LABELS: Record<string, string> = { topup: 'Зареждане', spend: 'Харчене', refund: 'Връщане', admin_grant: 'Бонус от администрация' }

/**
 * Read-only archive of the retired credit system. Nothing here can create, buy or spend credits; the page stays
 * only because old Stripe return URLs and the audit trail point to it. It is not linked from any menu.
 */
export default async function CreditsArchivePage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login?redirectTo=/dashboard/credits')

  const [{ data: bal }, { data: txs }] = await Promise.all([
    supabase.from('credit_balances').select('balance').eq('user_id', user.id).maybeSingle(),
    supabase.from('credit_transactions').select('id, amount, type, description, created_at').eq('user_id', user.id).order('created_at', { ascending: false }).limit(30),
  ])
  const balance = bal?.balance ?? 0

  return (
    <div className="max-w-3xl">
      <DashboardHeader title="Архив на кредитите" description="Кредитите са изведени от употреба. Записите се пазят за история." />
      <div className="rounded-xl border border-line bg-white p-6">
        <p className="text-sm text-muted">
          Кредити вече не се купуват, не се подаряват и не се харчат. Платените услуги ще бъдат предлагани директно в евро.
          {balance > 0 && ' Ако имаш остатъчен наследен баланс, той не се губи — пиши на поддръжката за уреждането му.'}
        </p>
        <p className="mt-4 text-sm text-ink">Наследен баланс: <span className="font-semibold tabular-nums">{balance.toLocaleString('bg-BG')}</span></p>
      </div>

      {(txs ?? []).length > 0 && (
        <section aria-labelledby="credit-history" className="mt-8">
          <h2 id="credit-history" className="mb-3 text-base font-semibold text-ink">История</h2>
          <ul className="divide-y divide-line rounded-xl border border-line bg-white">
            {(txs ?? []).map(t => (
              <li key={t.id} className="flex items-center justify-between gap-4 px-5 py-3 text-sm">
                <span className="min-w-0"><span className="block font-medium text-ink">{TYPE_LABELS[t.type] ?? t.type}</span>
                  {t.description && <span className="block truncate text-muted">{t.description}</span>}</span>
                <span className="shrink-0 text-right"><span className="block font-mono tabular-nums text-ink">{t.amount > 0 ? '+' : ''}{t.amount}</span>
                  <span className="block text-xs text-muted">{formatDate(t.created_at)}</span></span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
