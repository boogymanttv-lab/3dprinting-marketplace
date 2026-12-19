import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import Link from 'next/link'
import { ProductImage } from '@/components/listings/ProductImage'
import { formatPrice, formatRelativeTime, cn } from '@/lib/utils'
import { Plus, Edit, Eye, Search, ImageOff, AlertTriangle, CheckCircle2 } from 'lucide-react'
import { DeleteButton } from './DeleteButton'
import { LISTING_REMOVAL_MESSAGES } from '@/lib/listing-removal'
import { ArchiveButton } from './ArchiveButton'
import { DashboardHeader } from '@/components/dashboard/PageHeader'
import { ButtonLink } from '@/components/ui/Button'
import { EmptyState } from '@/components/ui/States'
import { ListingStatus } from '@/components/listings/ListingStatus'
import { shopTransition } from '@/lib/plans/transition'
import { createAdminClient } from '@/lib/supabase/admin'
import { PlanTransitionCard } from '@/components/dashboard/PlanTransitionCard'
import { ReactivateHiddenButton } from './ReactivateHiddenButton'
import { listingStatusKey, LISTING_STATUS_LABELS, type ListingStatusKey } from '@/lib/listing-status'

export const dynamic = 'force-dynamic'

type Row = {
  id: string; title: string; price: number; currency: string; images: string[] | null
  is_active: boolean; archived_at: string | null; hidden_reason: string | null; moderation_status: string | null; moderation_note: string | null
  quantity: number | null; view_count: number | null; created_at: string; updated_at: string | null
  category: { name: string } | null
}

const TABS: Array<{ key: 'all' | ListingStatusKey; label: string }> = [
  { key: 'all', label: 'Всички' },
  { key: 'active', label: LISTING_STATUS_LABELS.active },
  { key: 'needs_edit', label: LISTING_STATUS_LABELS.needs_edit },
  { key: 'limit_hidden', label: LISTING_STATUS_LABELS.limit_hidden },
  { key: 'archived', label: LISTING_STATUS_LABELS.archived },
]

export default async function ListingsPage({ searchParams }: { searchParams: Promise<{ limit?: string; removed?: string; status?: string; q?: string }> }) {
  const { limit: limitHit, removed, status: rawStatus, q: rawQ } = await searchParams
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login?redirectTo=/dashboard/listings')

  const { data: shop } = await supabase
    .from('my_shop')
    .select('id, name, plan:plans(name, max_listings)')
    .eq('owner_id', user.id)
    .maybeSingle()

  if (!shop) redirect('/open-shop')

  const { data, error } = await supabase
    .from('listings')
    .select('id, title, price, currency, images, is_active, archived_at, hidden_reason, moderation_status, moderation_note, quantity, view_count, created_at, updated_at, category:categories(name)')
    .eq('shop_id', shop.id)
    .eq('is_request_order', false)
    .order('created_at', { ascending: false })
  const listings = (data ?? []) as unknown as Row[]

  const planData = (Array.isArray(shop.plan) ? shop.plan[0] : shop.plan) as { name: string; max_listings: number | null } | null
  // The real limit comes from the database (current plan, grace period, final limit); the plans row is only a fallback.
  const transition = await shopTransition(createAdminClient(), shop.id)
  const maxListings = transition ? transition.currentCap : (planData?.max_listings ?? null)
  const counts = { all: listings.length, active: 0, needs_edit: 0, limit_hidden: 0, archived: 0 } as Record<'all' | ListingStatusKey, number>
  for (const listing of listings) counts[listingStatusKey(listing)] += 1
  const activeCount = listings.filter(listing => listing.is_active).length

  const status = TABS.some(tab => tab.key === rawStatus) ? rawStatus as 'all' | ListingStatusKey : 'all'
  const q = (typeof rawQ === 'string' ? rawQ : '').trim().slice(0, 80)
  const visible = listings.filter(listing =>
    (status === 'all' || listingStatusKey(listing) === status) &&
    (!q || listing.title.toLocaleLowerCase('bg').includes(q.toLocaleLowerCase('bg'))))
  const tabHref = (key: string) => {
    const params = new URLSearchParams()
    if (key !== 'all') params.set('status', key)
    if (q) params.set('q', q)
    const query = params.toString()
    return `/dashboard/listings${query ? `?${query}` : ''}`
  }
  const removedOk = removed === 'deleted' || removed === 'archived'

  return (
    <div className="max-w-6xl">
      <DashboardHeader
        title="Продукти и обяви"
        description={maxListings === null
          ? `${activeCount} активни обяви · ${planData?.name ?? 'план'} без лимит`
          : `${activeCount} от ${maxListings} активни обяви по плана ${planData?.name ?? ''}`.trim()}
        actions={<ButtonLink href="/dashboard/listings/new" variant="accent" leading={<Plus size={16} aria-hidden="true" />}>Нова обява</ButtonLink>}
      />

      <PlanTransitionCard planLabel={planData?.name ?? 'Free'} transition={transition} />

      {removed && removed in LISTING_REMOVAL_MESSAGES && (
        <div role="status" className={cn('mb-6 flex items-start gap-3 rounded-lg border px-4 py-3 text-sm',
          removedOk ? 'border-success/20 bg-success-soft text-success' : 'border-danger/20 bg-danger-soft text-danger')}>
          {removedOk ? <CheckCircle2 size={18} aria-hidden="true" className="mt-0.5 shrink-0" /> : <AlertTriangle size={18} aria-hidden="true" className="mt-0.5 shrink-0" />}
          {LISTING_REMOVAL_MESSAGES[removed as keyof typeof LISTING_REMOVAL_MESSAGES]}
        </div>
      )}

      {counts.limit_hidden > 0 && (
        <div role="status" className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warning/25 bg-warning-soft px-4 py-3 text-sm text-ink">
          <span className="flex items-start gap-2">
            <AlertTriangle size={18} aria-hidden="true" className="mt-0.5 shrink-0 text-warning" />
            {counts.limit_hidden} {counts.limit_hidden === 1 ? 'обява е скрита' : 'обяви са скрити'} поради лимита на плана. Не са изтрити — запазени са с цени, снимки, поръчки и отзиви. Не заемат активно място.
          </span>
          <span className="flex gap-2"><ReactivateHiddenButton /><ButtonLink href="/plans" variant="secondary" size="sm">Виж плановете</ButtonLink></span>
        </div>
      )}

      {maxListings !== null && (limitHit === '1' || (counts.archived > 0 && activeCount >= maxListings)) && (
        <div role="status" className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warning/25 bg-warning-soft px-4 py-3 text-sm text-ink">
          <span className="flex items-start gap-2">
            <AlertTriangle size={18} aria-hidden="true" className="mt-0.5 shrink-0 text-warning" />
            {limitHit === '1'
              ? `Достигнал си лимита от ${maxListings} активни обяви. Архивирай друга обява или смени плана, за да активираш тази.`
              : `Планът ти позволява ${maxListings} активни обяви. Архивираните обяви не са изтрити и можеш да ги активираш, когато имаш свободно място.`}
          </span>
          <ButtonLink href="/plans" variant="secondary" size="sm">Виж плановете</ButtonLink>
        </div>
      )}

      {maxListings !== null && (
        <div className="mb-6 rounded-xl border border-line bg-white p-5">
          <div className="flex items-baseline justify-between text-sm">
            <span className="font-medium text-ink">Използвани места за обяви</span>
            <span className="text-muted tabular-nums">{activeCount} / {maxListings}</span>
          </div>
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-sand" role="progressbar" aria-valuemin={0} aria-valuemax={maxListings} aria-valuenow={activeCount} aria-label="Активни обяви спрямо лимита">
            <div className={cn('h-full rounded-full', activeCount >= maxListings ? 'bg-danger' : 'bg-gold')} style={{ width: `${Math.min(100, (activeCount / maxListings) * 100)}%` }} />
          </div>
        </div>
      )}

      {error ? (
        <div role="alert" className="rounded-xl border border-danger/20 bg-danger-soft p-6 text-sm text-danger">
          Обявите не можаха да се заредят. Опресни страницата след малко.
        </div>
      ) : listings.length === 0 ? (
        <EmptyState
          title="Още нямаш обяви"
          description="Добави първата си обява — снимки, цена, материал и наличност. Тя ще се появи в каталога веднага."
          action={<ButtonLink href="/dashboard/listings/new" variant="accent" leading={<Plus size={16} aria-hidden="true" />}>Добави обява</ButtonLink>}
        />
      ) : (
        <section aria-label="Списък с обяви" className="overflow-hidden rounded-xl border border-line bg-white">
          <div className="flex flex-col gap-3 border-b border-line p-4 md:flex-row md:items-center md:justify-between">
            <nav aria-label="Филтър по статус" className="-mx-1 flex gap-1 overflow-x-auto px-1">
              {TABS.map(tab => (
                <Link key={tab.key} href={tabHref(tab.key)} aria-current={status === tab.key ? 'page' : undefined}
                  className={cn('inline-flex h-9 shrink-0 items-center gap-2 rounded-lg px-3 text-sm transition-colors',
                    status === tab.key ? 'bg-ink text-white' : 'text-muted hover:bg-subtle hover:text-ink')}>
                  {tab.label}
                  <span className={cn('rounded px-1.5 text-xs tabular-nums', status === tab.key ? 'bg-white/15' : 'bg-subtle')}>{counts[tab.key]}</span>
                </Link>
              ))}
            </nav>
            <form method="get" action="/dashboard/listings" role="search" className="relative md:w-72">
              {status !== 'all' && <input type="hidden" name="status" value={status} />}
              <Search size={16} aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted" />
              <label htmlFor="listing-search" className="sr-only">Търси в обявите</label>
              <input id="listing-search" name="q" defaultValue={q} placeholder="Търси по заглавие"
                className="h-9 w-full rounded-lg border border-line-strong bg-white pr-3 pl-9 text-sm text-ink placeholder:text-muted focus:border-ink focus:ring-4 focus:ring-gold/15 focus:outline-none" />
            </form>
          </div>

          {visible.length === 0 ? (
            <div className="px-6 py-14 text-center">
              <p className="font-medium text-ink">Няма обяви по тези условия</p>
              <p className="mt-1 text-sm text-muted">Смени филтъра или изчисти търсенето.</p>
              <Link href="/dashboard/listings" className="mt-4 inline-block text-sm font-medium text-gold hover:underline">Покажи всички</Link>
            </div>
          ) : (
            <>
              {/* Desktop table */}
              <table className="hidden w-full text-sm md:table">
                <thead className="border-b border-line bg-subtle text-left text-xs text-muted">
                  <tr>
                    <th scope="col" className="px-4 py-3 font-medium">Обява</th>
                    <th scope="col" className="px-4 py-3 font-medium">Статус</th>
                    <th scope="col" className="px-4 py-3 text-right font-medium">Цена</th>
                    <th scope="col" className="px-4 py-3 text-right font-medium">Наличност</th>
                    <th scope="col" className="px-4 py-3 text-right font-medium">Прегледи</th>
                    <th scope="col" className="px-4 py-3 font-medium">Добавена</th>
                    <th scope="col" className="px-4 py-3"><span className="sr-only">Действия</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {visible.map(listing => (
                    <tr key={listing.id} className="align-middle hover:bg-subtle/60">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <Thumb listing={listing} />
                          <div className="min-w-0">
                            <Link href={`/dashboard/listings/${listing.id}/edit`} className="line-clamp-1 font-medium text-ink hover:underline">{listing.title}</Link>
                            <p className="text-xs text-muted">{listing.category?.name ?? 'Без категория'}</p>
                            {listing.moderation_status === 'flagged' && listing.moderation_note && (
                              <p className="mt-1 max-w-md text-xs text-warning">Модератор: {listing.moderation_note}</p>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3"><ListingStatus listing={listing} /></td>
                      <td className="px-4 py-3 text-right font-medium whitespace-nowrap text-ink tabular-nums">{formatPrice(listing.price, listing.currency)}</td>
                      <td className="px-4 py-3 text-right text-muted tabular-nums">{listing.quantity ?? '—'}</td>
                      <td className="px-4 py-3 text-right text-muted tabular-nums">{listing.view_count ?? 0}</td>
                      <td className="px-4 py-3 whitespace-nowrap text-muted">{formatRelativeTime(listing.created_at)}</td>
                      <td className="px-4 py-3"><Actions listing={listing} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {/* Mobile list */}
              <ul className="divide-y divide-line md:hidden">
                {visible.map(listing => (
                  <li key={listing.id} className="p-4">
                    <div className="flex gap-3">
                      <Thumb listing={listing} />
                      <div className="min-w-0 flex-1">
                        <Link href={`/dashboard/listings/${listing.id}/edit`} className="line-clamp-2 font-medium text-ink">{listing.title}</Link>
                        <p className="mt-0.5 text-xs text-muted">{listing.category?.name ?? 'Без категория'} · {formatRelativeTime(listing.created_at)}</p>
                        <div className="mt-2"><ListingStatus listing={listing} /></div>
                      </div>
                      <p className="shrink-0 font-medium text-ink tabular-nums">{formatPrice(listing.price, listing.currency)}</p>
                    </div>
                    {listing.moderation_status === 'flagged' && listing.moderation_note && (
                      <p className="mt-2 text-xs text-warning">Модератор: {listing.moderation_note}</p>
                    )}
                    <div className="mt-3 flex items-center justify-between text-xs text-muted">
                      <span>Наличност {listing.quantity ?? '—'} · {listing.view_count ?? 0} прегледа</span>
                      <Actions listing={listing} />
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}
    </div>
  )
}

function Thumb({ listing }: { listing: Row }) {
  return (
    <span className="relative flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-line bg-sand text-muted">
      {listing.images?.[0]
        ? <ProductImage src={listing.images[0]} alt="" sizes="48px" thumbnail={48} className="object-cover" />
        : <ImageOff size={16} aria-hidden="true" />}
    </span>
  )
}

const iconButton = 'inline-flex size-9 items-center justify-center rounded-lg border border-line bg-white text-muted transition-colors hover:border-line-strong hover:text-ink'

function Actions({ listing }: { listing: Row }) {
  return (
    <div className="flex items-center justify-end gap-1.5">
      {listing.is_active && (
        <Link href={`/listings/${listing.id}`} className={iconButton} title="Виж в сайта" aria-label={`Виж „${listing.title}“ в сайта`}>
          <Eye size={15} aria-hidden="true" />
        </Link>
      )}
      <Link href={`/dashboard/listings/${listing.id}/edit`} className={iconButton} title="Редактирай" aria-label={`Редактирай „${listing.title}“`}>
        <Edit size={15} aria-hidden="true" />
      </Link>
      {/* Archive/restore is a different, reversible action from delete. A moderator-returned listing that is not archived is
          edited instead (it cannot be archived or published by the seller); an archived one can be restored to "За редакция". */}
      {(listing.moderation_status !== 'flagged' || listing.archived_at) && <ArchiveButton listingId={listing.id} isActive={listing.is_active} flagged={listing.moderation_status === 'flagged'} />}
      <DeleteButton listingId={listing.id} archived={Boolean(listing.archived_at)} />
    </div>
  )
}
