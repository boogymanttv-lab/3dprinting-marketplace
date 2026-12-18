import Link from 'next/link'
import { createAdminClient } from '@/lib/supabase/admin'

type Shop = { id: string; description: string | null; logo_url: string | null; banner_url: string | null; city: string | null }
type SellerMetrics = { shop_views: number; listing_views: number; orders: number; completed: number; offers: number; accepted: number;
  ad_impressions: number; ad_clicks: number; top: { id: string; title: string; views: number }[] }

export async function SellerGrowth({ shopId, days }: { shopId: string; days: number }) {
  // Caller must verify ownership before using this server-only aggregate.
  const admin = createAdminClient()
  const [metrics, shop, capabilities, listings] = await Promise.all([
    admin.rpc('growth_seller_metrics', { p_shop: shopId, p_days: days }),
    admin.from('shops').select('id,description,logo_url,banner_url,city').eq('id', shopId).single(),
    admin.from('shop_capabilities').select('technologies,materials').eq('shop_id', shopId).maybeSingle(),
    admin.from('listings').select('id', { count: 'exact', head: true }).eq('shop_id', shopId).eq('is_active', true).eq('is_request_order', false),
  ])
  if (metrics.error || shop.error || capabilities.error || listings.error) return <p role="status">Статистиката временно не е достъпна.</p>
  const m = metrics.data as SellerMetrics, s = shop.data as Shop
  const checks = [
    { done: !!s.description?.trim(), label: 'Добави описание', href: '/dashboard/settings' },
    { done: !!(s.logo_url && s.banner_url), label: 'Добави лого и корица', href: '/dashboard/settings' },
    { done: !!(capabilities.data?.technologies?.length && capabilities.data?.materials?.length), label: 'Посочи технологии и материали', href: '/dashboard/capabilities' },
    { done: (listings.count ?? 0)>0, label: 'Публикувай първа обява', href: '/dashboard/listings/new' },
    { done: !!s.city, label: 'Посочи град и провери настройките', href: '/dashboard/settings' },
  ]
  const values: [string,number][] = [['Посещения на магазина',m.shop_views],['Прегледи на обяви',m.listing_views],
    ['Поръчки',m.orders],['Завършени поръчки',m.completed],['Изпратени оферти',m.offers],['Приети оферти',m.accepted],
    ['Рекламни показвания',m.ad_impressions],['Рекламни кликвания',m.ad_clicks]]
  return <section className="mb-8 space-y-5 rounded-xl border border-line p-5">
    <h2 className="text-xl font-semibold">Развитие на магазина</h2>
    <nav className="flex gap-3" aria-label="Период">{[7,30,90].map(d => <Link key={d} href={`/dashboard/stats?days=${d}`}
      aria-current={d===days?'page':undefined} className={`rounded border px-3 py-1 ${d===days?'border-ink font-semibold':'border-line'}`}>{d} дни</Link>)}</nav>
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{values.map(([label,value]) => <div key={label} className="rounded-lg bg-subtle p-3"><p className="text-sm text-muted">{label}</p><strong>{Number(value).toLocaleString('bg-BG')}</strong></div>)}</div>
    <p className="text-sm text-muted">Прегледите се отчитат само след аналитично съгласие и започват от внедряването. Приетите оферти са {m.offers ? `${(100*m.accepted/m.offers).toFixed(1)}%` : '—'} от изпратените през периода. Това е съотношение по записи, без проследяване на отделни посетители.</p>
    {!!m.top.length && <div><h3 className="font-semibold">Най-разглеждани обяви</h3><ul>{m.top.map(l => <li key={l.id}><Link className="underline" href={`/listings/${l.id}`}>{l.title}</Link> · {Number(l.views).toLocaleString('bg-BG')}</li>)}</ul></div>}
    <div><h3 className="font-semibold">Завършеност · {checks.filter(c=>c.done).length}/{checks.length}</h3>
      <ul className="mt-2 space-y-1 text-sm">{checks.map(c=><li key={c.label}>{c.done?'✓ ':''}<Link className={c.done?'text-muted':'underline'} href={c.href}>{c.label}</Link></li>)}</ul></div>
  </section>
}
