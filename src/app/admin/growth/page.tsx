import { redirect } from 'next/navigation'
import Link from 'next/link'
import { getCurrentUserAndRole, hasMinRole } from '@/lib/admin-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { DashboardHeader } from '@/components/dashboard/PageHeader'
import { ReferralControl } from '@/components/growth/GrowthActions'
import { PLAN_CATALOG } from '@/lib/plans/catalog'

export const dynamic = 'force-dynamic'

type Metrics = Record<string, number | null>
const labels: [string, string][] = [
  ['registrations','Регистрации'], ['buyers','Активни купувачи'], ['sellers','Активни производители'],
  ['shops','Нови магазини'], ['listings','Нови обяви'], ['requests','Заявки'], ['offers','Получени оферти'],
  ['accepted','Приети оферти'], ['response_hours','Среден първи отговор (часа)'], ['completed','Завършени поръчки'],
  ['repeat_buyers','Повторни купувачи'], ['request_conversion','Заявки с приета оферта'],
  ['orders_cod','Поръчки с наложен платеж'], ['orders_onsite','Поръчки на място'],
  ['orders_card_unverified','Картови поръчки, непотвърден режим'],
  ['ledger_gmv_eur_cents','Оборот по картовия регистър EUR, цента'], ['ledger_refunds_eur_cents','Възстановени суми по същия регистър EUR, цента'],
  ['ledger_commission_eur_cents','Комисиони по регистъра след кредитиране EUR, цента'], ['issued_net_eur_cents','Издадени документи нето EUR, цента'],
]
const format = (n: number | null | undefined) => n == null ? '—' : Number(n).toLocaleString('bg-BG', { maximumFractionDigits: 2 })

export default async function GrowthAdmin({ searchParams }: { searchParams: Promise<{ days?: string }> }) {
  const { user, role } = await getCurrentUserAndRole()
  if (!user || !hasMinRole(role, 'operator')) redirect('/admin')
  const days = [7,30,90].includes(Number((await searchParams).days)) ? Number((await searchParams).days) : 30
  const admin = createAdminClient()
  const { data, error } = await admin.rpc('growth_admin_metrics', { p_days: days })
  if (error) throw new Error('Неуспешно зареждане на статистиката.')
  const periods = data as Record<string, Metrics>
  const { data: codes } = await admin.from('growth_referral_codes').select('user_id,enabled').order('created_at', { ascending: false }).limit(50)
  const livePrices = process.env.STRIPE_MODE === 'live' ? PLAN_CATALOG.filter(p => p.priceCents > 0).flatMap(p => {
    const id = process.env[`PRINTINGBG_LIVE_${p.id.toUpperCase()}_PRICE`]
    return id && /^price_[a-zA-Z0-9]+$/.test(id) ? [{ id, cents: p.priceCents }] : []
  }) : []
  const unique = new Set(livePrices.map(p => p.id)).size === livePrices.length
  const subs = unique && livePrices.length ? await Promise.all(livePrices.map(async p => {
    const { count, error: e } = await admin.from('billing_subscriptions').select('checkout_id', { count: 'exact', head: true })
      .eq('price_id', p.id).eq('status', 'active').eq('latest_invoice_status', 'paid').not('paid_invoice', 'is', null).gt('paid_until', new Date().toISOString())
    return { count: e ? null : count, cents: p.cents }
  })) : null
  const verified = subs && subs.every(s => s.count !== null)
  const paid = verified ? subs.reduce((sum,s) => sum + (s.count ?? 0), 0) : null
  const mrr = verified ? subs.reduce((sum,s) => sum + (s.count ?? 0)*s.cents, 0)/100 : null
  const refCounts = await Promise.all((codes ?? []).map(async c => {
    const { count } = await admin.from('growth_referrals').select('referred_id', { count: 'exact', head: true }).eq('referrer_id', c.user_id)
    return { ...c, count }
  }))
  const current = periods['0'], previous = periods['1']
  const ratio = (a: string, b: string) => current[b] ? `${format((current[a] ?? 0)/Number(current[b])*100)}%` : '—'
  return <div className="max-w-5xl space-y-7">
    <DashboardHeader title="Развитие на платформата" description="Оперативни показатели по периоди и контрол на поканите." />
    <nav className="flex gap-3" aria-label="Период">{[7,30,90].map(d => <Link key={d} href={`/admin/growth?days=${d}`} aria-current={days === d ? 'page' : undefined} className={`rounded-lg border px-3 py-2 ${days === d ? 'border-ink font-semibold' : 'border-line'}`}>{d} дни</Link>)}</nav>
    <div className="grid gap-3 sm:grid-cols-3">
      <p className="rounded-xl border border-line p-4">Платени активни абонаменти с потвърдена фактура<br/><strong>{format(paid)}</strong></p>
      <p className="rounded-xl border border-line p-4">Текущ MRR по конфигурираните месечни цени<br/><strong>{mrr === null ? 'Непотвърден' : `€${format(mrr)}`}</strong></p>
      <p className="rounded-xl border border-line p-4">Заявки с приета оферта<br/><strong>{ratio('request_conversion','requests')}</strong></p>
    </div>
    <p className="text-sm text-muted">Активност означава поръчка или заявка за купувач и поръчка или оферта за производител. Периодите са последните {days} дни и предходните {days}. Оперативните записи може да включват исторически тестове. Картовите поръчки не удостоверяват плащане. Картовият регистър няма надежден маркер за Live режим. Сумите са по дата на първоначалното плащане и включват последващите корекции; не доказват реално получен приход. Другите валути не са включени. Издадените документи са счетоводен регистър, без ДДС, след кредитни известия, и не доказват получени средства. Оборотът на магазините не е приход на платформата. MRR е текуща оценка по каталог и потвърдени локални фактури; исторически MRR и реализиран паричен приход не са налични.</p>
    <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr className="border-b border-line"><th>Показател</th><th>Текущ</th><th>Предходен</th><th>Разлика</th></tr></thead>
      <tbody>{labels.map(([key,label]) => <tr key={key} className="border-b border-line"><th className="py-2 font-medium">{label}</th><td>{format(current[key])}</td><td>{format(previous[key])}</td><td>{current[key] == null || previous[key] == null ? '—' : format(Number(current[key])-Number(previous[key]))}</td></tr>)}</tbody></table></div>
    <section className="space-y-3"><h2 className="text-lg font-semibold">Управление на поканите</h2><p className="text-sm text-muted">Последните 50 кода. Спирането предотвратява нови регистрации чрез кода.</p>
      {refCounts.map(c => <div key={c.user_id} className="flex flex-wrap items-center justify-between gap-2 border-b border-line py-2"><span>Код …{c.user_id.slice(-6)} · {c.count ?? '—'} регистрации</span><ReferralControl id={c.user_id} enabled={c.enabled} /></div>)}
    </section>
  </div>
}
