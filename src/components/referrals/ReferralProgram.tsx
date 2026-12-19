import Image from 'next/image'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { DashboardHeader } from '@/components/dashboard/PageHeader'
import { ReferralShare } from './ReferralActions'
import { referralUrl, REFERRAL_CODE, SHOP_SLUG, type ReferralSummary } from '@/lib/referrals'

function LinkCard({ code, shop }: { code: string; shop?: string }) {
  const kind = shop ? 'shop' : 'personal'
  const qr = '/api/growth/referral-qr/' + kind
  return <section className="space-y-4 rounded-2xl border border-line bg-white p-5">
    <h2 className="text-xl font-semibold">{shop ? 'Връзка към магазина' : 'Лична реферална връзка'}</h2>
    <ReferralShare url={referralUrl(code, shop)} />
    <div className="flex flex-wrap items-center gap-5">
      <Image unoptimized src={qr + '?format=svg'} alt={shop ? 'QR код на магазина' : 'Личен реферален QR код'} width={176} height={176} />
      <div className="space-y-2"><p className="text-sm text-muted">QR код за печат</p>
        <div className="flex flex-wrap gap-3 text-sm font-medium text-ink">
          {(['png', 'svg'] as const).map(f => <a key={f} className="underline" download={'3dprintingbg-' + kind + '.' + f} href={qr + '?format=' + f}>Изтегли {f.toUpperCase()}</a>)}
        </div></div>
    </div>
  </section>
}
const labels: [keyof Omit<ReferralSummary, 'history'>, string][] = [
  ['visits', 'Отчетени посещения'], ['shopVisits', 'Посещения към магазина'], ['registrations', 'Успешни регистрации'],
  ['confirmed', 'Потвърдени акаунти'], ['shops', 'Привлечени магазини'], ['publicShops', 'Публични магазини'],
]
export async function ReferralProgram() {
  const client = await createClient()
  const { data: { user } } = await client.auth.getUser()
  if (!user) redirect('/login?redirectTo=/account/referrals')
  const [ref, shop, stats] = await Promise.all([
    client.rpc('growth_my_referral'),
    client.from('my_shop').select('slug,is_active').eq('owner_id', user.id).maybeSingle(),
    client.rpc('growth_my_referral_summary'),
  ])
  const code = (ref.data as { code?: string } | null)?.code
  const s = stats.error ? null : stats.data as ReferralSummary | null
  const conversion = s && s.visits > 0 ? (s.conversions / s.visits * 100).toLocaleString('bg-BG', { maximumFractionDigits: 1 }) + '%' : '—'
  return <div className="max-w-3xl space-y-6">
    <DashboardHeader title="Реферална програма" description="Споделяй платформата и проследявай резултатите от поканите си." />
    {code && REFERRAL_CODE.test(code) ? <><LinkCard code={code} />
      {shop.data?.is_active && SHOP_SLUG.test(shop.data.slug) && <LinkCard code={code} shop={shop.data.slug} />}</> : <p className="text-muted">Рефералният код е спрян или временно недостъпен.</p>}
    <section className="space-y-3 rounded-2xl border border-line p-5"><h2 className="text-xl font-semibold">Статистика</h2>
      {s ? <><div className="grid gap-3 sm:grid-cols-2">{labels.map(([key, label]) => <div key={key} className="rounded-xl border border-line p-3"><p className="text-sm text-muted">{label}</p><strong className="text-xl">{s[key]}</strong></div>)}
        <div className="rounded-xl border border-line p-3"><p className="text-sm text-muted">Конверсия на отчетени посещения</p><strong>{conversion}</strong></div></div>
        <p className="text-sm text-muted">Отчитаме със съгласие за аналитика веднъж на код за браузърен таб. Уникални посетители не се измерват. Конверсията включва свързаните с отчетено посещение регистрации до 24 часа.</p>
        <h3 className="font-semibold">История на препоръките</h3>
        {s.history.length ? <ul className="space-y-1 text-sm">{s.history.map(h => <li key={h.day}>{h.day} · {h.registrations} регистрации · {h.confirmed} потвърдени</li>)}</ul> : <p className="text-muted">Няма отчетени регистрации.</p>}</>
        : <p className="text-muted">Статистиката временно не е достъпна.</p>}
    </section>
  </div>
}
