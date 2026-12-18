import Link from 'next/link'
import Image from 'next/image'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { DashboardHeader } from '@/components/dashboard/PageHeader'
import { Preference, SharePublic } from '@/components/growth/GrowthActions'

export const dynamic = 'force-dynamic'
export const metadata = { robots: { index: false, follow: false } }

export default async function GrowthAccount() {
  const client = await createClient()
  const { data: { user } } = await client.auth.getUser()
  if (!user) redirect('/login?redirectTo=/account/growth')
  const [ref, follows, searches, notices, shop, recommendations] = await Promise.all([
    client.rpc('growth_my_referral'),
    client.from('shop_follows').select('shop_id,notifications_enabled').eq('user_id', user.id).limit(100),
    client.from('saved_searches').select('id,query,category,notifications_enabled').eq('user_id', user.id).order('created_at', { ascending: false }).limit(100),
    client.rpc('growth_new_listings'),
    client.from('my_shop').select('slug').eq('owner_id', user.id).maybeSingle(),
    client.rpc('growth_recommendations'),
  ])
  if (ref.error || follows.error || searches.error || notices.error) throw new Error('Неуспешно зареждане на предпочитанията.')
  const ids = (follows.data ?? []).map(f => f.shop_id)
  const { data: shops } = ids.length ? await client.from('shops_public').select('id,slug,name').in('id', ids) : { data: [] }
  const referral = ref.data as { code: string | null; registrations: number }
  const ownShop = shop.data?.slug
  return <div className="max-w-3xl space-y-8">
    <DashboardHeader title="Следвани и препоръки" description="Управлявай запазените търсения, известията и личната си покана." />
    <section className="space-y-3 rounded-xl border border-line p-5">
      <h2 className="text-lg font-semibold">Лична покана</h2>
      <p>Потвърдени регистрации чрез твоята връзка: {referral.registrations}</p>
      {referral.code ? <><p className="break-all text-sm">https://www.3dprintingbg.com/register?ref={referral.code}</p>
        <SharePublic url={`https://www.3dprintingbg.com/register?ref=${referral.code}`} /></> : <p>Кодът е спрян от администратор.</p>}
      <p className="text-sm text-muted">Поканите не дават награди или кредити.</p>
    </section>
    {ownShop && <section className="space-y-2"><h2 className="font-semibold">QR код на магазина</h2>
      {/* Local SVG, generated without an external QR service. */}
      <Image unoptimized src={`/api/growth/shop-qr/${ownShop}`} width={160} height={160} alt="QR код към публичния магазин" />
      <a className="underline" download={`store-${ownShop}.svg`} href={`/api/growth/shop-qr/${ownShop}`}>Изтегли QR кода</a>
    </section>}
    <section className="space-y-3"><h2 className="text-lg font-semibold">Следвани магазини</h2>
      {!follows.data?.length && <p className="text-muted">Следвай магазин от публичната му страница.</p>}
      {(follows.data ?? []).map(f => { const s = shops?.find(x => x.id === f.shop_id); return <div key={f.shop_id} className="space-y-2 border-b border-line pb-3">
        {s ? <Link className="font-medium underline" href={`/stores/${s.slug}`}>{s.name}</Link> : <span>Недостъпен магазин</span>}
        <Preference kind="shop" id={f.shop_id} enabled={f.notifications_enabled} />
      </div> })}
    </section>
    <section className="space-y-3"><h2 className="text-lg font-semibold">Запазени търсения</h2>
      {!searches.data?.length && <p className="text-muted">Запази търсене от каталога.</p>}
      {(searches.data ?? []).map(q => <div key={q.id} className="space-y-2 border-b border-line pb-3">
        <Link className="underline" href={`/listings?${new URLSearchParams({ q: q.query, ...(q.category ? { category: q.category } : {}) })}`}>{q.query}</Link>
        <Preference kind="search" id={q.id} enabled={q.notifications_enabled} />
      </div>)}
    </section>
    <section className="space-y-3"><h2 className="text-lg font-semibold">Нови подходящи обяви</h2>
      <p className="text-sm text-muted">До 50 съвпадения от последните 30 дни при включени известия. Известията са само в профила.</p>
      {!notices.data?.length && <p>Няма нови съвпадения.</p>}
      <ul className="space-y-2">{(notices.data ?? []).map((n: { id: string; title: string }) => <li key={n.id}><Link className="underline" href={`/listings/${n.id}`}>{n.title}</Link></li>)}</ul>
    </section>
    <section className="space-y-3"><h2 className="text-lg font-semibold">Препоръчани обяви</h2>
      <p className="text-sm text-muted">Според следваните магазини и запазените търсения.</p>
      {!recommendations.data?.length && <p>Запази търсене или последвай магазин за препоръки.</p>}
      <ul>{(recommendations.data ?? []).map((r: { id: string; title: string }) => <li key={r.id}><Link className="underline" href={`/listings/${r.id}`}>{r.title}</Link></li>)}</ul>
    </section>
  </div>
}
