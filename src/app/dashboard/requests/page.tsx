import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import Link from 'next/link'
import { formatPrice, formatRelativeTime } from '@/lib/utils'
import { DashboardHeader, StatCard } from '@/components/dashboard/PageHeader'
import { Badge } from '@/components/ui/Badge'
import { ButtonLink } from '@/components/ui/Button'
import { EmptyState } from '@/components/ui/States'

export const dynamic = 'force-dynamic'

const OFFER_STATUS: Record<string, { label: string; variant: 'warning' | 'success' | 'muted' }> = {
  pending: { label: 'Чака отговор', variant: 'warning' },
  accepted: { label: 'Приета', variant: 'success' },
  declined: { label: 'Отхвърлена', variant: 'muted' },
}

interface Props { searchParams: Promise<{ tab?: string }> }

export default async function DashboardRequestsPage({ searchParams }: Props) {
  const { tab: tabParam } = await searchParams
  const tab = tabParam === 'mine' ? 'mine' : 'open'

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login?redirectTo=/dashboard/requests')

  const { data: shop } = await supabase
    .from('my_shop')
    .select('id, name')
    .eq('owner_id', user.id)
    .maybeSingle()

  if (!shop) redirect('/open-shop')

  // Оферти, изпратени от този магазин
  const { data: myOffers } = await supabase
    .from('request_offers')
    .select('*, request:requests!request_offers_request_id_fkey(id, title, status)')
    .eq('shop_id', shop.id)
    .order('created_at', { ascending: false })

  const offeredRequestIds = new Set((myOffers ?? []).map(o => o.request_id))

  // Отворени заявки, за които този магазин още не е предложил оферта
  const { data: openRequests } = await supabase
    .from('requests')
    .select('*, category:categories(id, name, slug)')
    .eq('status', 'open')
    .order('created_at', { ascending: false })
    .limit(40)

  const availableRequests = (openRequests ?? []).filter(r => !offeredRequestIds.has(r.id))

  const budget = (r: { budget_min: number | null; budget_max: number | null; currency: string }) =>
    r.budget_min && r.budget_max ? `${formatPrice(r.budget_min, r.currency)} – ${formatPrice(r.budget_max, r.currency)}`
      : r.budget_min || r.budget_max ? formatPrice((r.budget_min ?? r.budget_max)!, r.currency) : null
  const pendingCount = (myOffers ?? []).filter(o => o.status === 'pending').length
  const acceptedCount = (myOffers ?? []).filter(o => o.status === 'accepted').length

  const tabs = [
    { key: 'open', label: 'Отворени заявки', count: availableRequests.length, href: '/dashboard/requests' },
    { key: 'mine', label: 'Моите оферти', count: myOffers?.length ?? 0, href: '/dashboard/requests?tab=mine' },
  ]

  return (
    <div className="max-w-5xl">
      <DashboardHeader title="Заявки и оферти" description={`${shop.name} · предлагай цена на заявки от купувачи.`} />

      <div className="mb-6 grid grid-cols-3 gap-3">
        <StatCard label="Отворени за теб" value={availableRequests.length} />
        <StatCard label="Чакат отговор" value={pendingCount} />
        <StatCard label="Приети оферти" value={acceptedCount} />
      </div>

      <nav aria-label="Изглед" className="mb-5 flex gap-1 border-b border-line">
        {tabs.map(t => (
          <Link key={t.key} href={t.href} aria-current={tab === t.key ? 'page' : undefined}
            className={`-mb-px border-b-2 px-4 py-2.5 text-sm font-medium transition-colors ${tab === t.key ? 'border-ink text-ink' : 'border-transparent text-muted hover:text-ink'}`}>
            {t.label} <span className="ml-1 text-xs text-muted tabular-nums">{t.count}</span>
          </Link>
        ))}
      </nav>

      {tab === 'open' ? (
        availableRequests.length > 0 ? (
          <ul className="space-y-3">
            {availableRequests.map(r => (
              <li key={r.id}>
                <Link href={`/requests/${r.id}`} className="block rounded-xl border border-line bg-white p-5 transition-colors hover:border-line-strong">
                  <div className="flex items-start justify-between gap-3">
                    <h3 className="font-medium text-ink">{r.title}</h3>
                    <span className="shrink-0 text-sm font-medium text-ink">Оферирай →</span>
                  </div>
                  <p className="mt-1 line-clamp-2 text-sm text-muted">{r.description}</p>
                  <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-muted">
                    {r.category && <span>{r.category.name}</span>}
                    {budget(r) && <span className="tabular-nums">Бюджет {budget(r)}</span>}
                    {r.quantity && <span>{r.quantity} бр.</span>}
                    <span className="sm:ml-auto">{formatRelativeTime(r.created_at)}</span>
                  </p>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState title="Няма нови отворени заявки" description="Заявките, на които още не си отговорил, ще се появят тук." action={<ButtonLink href="/requests" variant="secondary">Всички заявки</ButtonLink>} />
        )
      ) : (myOffers && myOffers.length > 0) ? (
        <ul className="space-y-3">
          {myOffers.map(o => {
            const st = OFFER_STATUS[o.status] ?? OFFER_STATUS.pending
            return (
              <li key={o.id}>
                <Link href={`/requests/${o.request_id}`} className="block rounded-xl border border-line bg-white p-5 transition-colors hover:border-line-strong">
                  <div className="flex items-start justify-between gap-3">
                    <h3 className="font-medium text-ink">{o.request?.title ?? 'Заявка'}</h3>
                    <Badge variant={st.variant}>{st.label}</Badge>
                  </div>
                  <p className="mt-3 flex items-center gap-4 text-[13px] text-muted">
                    <span className="text-base font-semibold text-ink tabular-nums">{formatPrice(o.price, o.currency)}</span>
                    {o.eta_days && <span>~{o.eta_days} дни</span>}
                    <span className="ml-auto">{formatRelativeTime(o.created_at)}</span>
                  </p>
                </Link>
              </li>
            )
          })}
        </ul>
      ) : (
        <EmptyState title="Още нямаш изпратени оферти" description="Отвори заявка, която ти подхожда, и предложи цена и срок." action={<ButtonLink href="/dashboard/requests">Виж отворените заявки</ButtonLink>} />
      )}
    </div>
  )
}
