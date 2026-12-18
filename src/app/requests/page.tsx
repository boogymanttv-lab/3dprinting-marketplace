import { createClient } from '@/lib/supabase/server'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { formatPrice, formatRelativeTime, formatDate } from '@/lib/utils'
import { REQUEST_STATUS_LABELS, type PrintRequest, type RequestStatus } from '@/types'
import { Plus, Clock, MapPin } from 'lucide-react'
import { Badge } from '@/components/ui/Badge'
import { ButtonLink } from '@/components/ui/Button'
import { EmptyState } from '@/components/ui/States'
import type { Metadata } from 'next'
import { DIRECTORY_PAGE_SIZE, directoryPage, directoryUrl } from '@/lib/pagination'
import { DirectoryPagination } from '@/components/ui/DirectoryPagination'

const SITE_URL = process.env.NEXT_PUBLIC_APP_URL ?? 'https://www.3dprintingbg.com'

const metadata: Metadata = {
  title: 'Индивидуални заявки за 3D печат — публикувай поръчка',
  description: 'Опиши какво искаш да бъде изработено с 3D печат и получи индивидуални оферти от независими продавачи в България.',
  alternates: { canonical: `${SITE_URL}/requests` },
}

export const revalidate = 60

interface SearchParams { category?: string; tab?: string; page?: string }

export async function generateMetadata({ searchParams }: { searchParams: Promise<SearchParams> }): Promise<Metadata> {
  const params = await searchParams
  const filtered = params.category || params.tab === 'mine'
  const page = directoryPage(params.page) ?? 1
  return { ...metadata, alternates: { canonical: directoryUrl('/requests', {}, page) }, ...(filtered ? { robots: { index: false, follow: true } } : {}) }
}

export default async function RequestsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams
  const page = directoryPage(params.page)
  if (!page) notFound()
  if (params.tab !== undefined && params.tab !== 'mine' && params.tab !== 'open') notFound()
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  const tab = params.tab === 'mine' && user ? 'mine' : 'open'

  const { data: categories, error: categoriesError } = await supabase
    .from('categories')
    .select('id, name, slug, icon')
    .is('parent_id', null)
    .order('sort_order')

  if (categoriesError) throw categoriesError

  const category = params.category === undefined ? undefined : categories?.find(item => item.slug === params.category)
  if (params.category !== undefined && !category) notFound()

  let query = supabase
    .from('requests')
    .select(tab === 'mine' ? '*, category:categories(id, name, slug), offers:request_offers!request_offers_request_id_fkey(id)' : '*, category:categories(id, name, slug)', { count: 'exact' })
    .order('created_at', { ascending: false }).order('id')
    .range((page-1)*DIRECTORY_PAGE_SIZE, page*DIRECTORY_PAGE_SIZE-1)

  if (tab === 'mine') {
    query = query.eq('buyer_id', user!.id)
  } else {
    query = query.eq('status', 'open')
    if (category) query = query.eq('category_id', category.id)
  }

  const { data: requests, count, error } = await query
  if (error?.code === 'PGRST103' || (page > 1 && (count ?? 0) <= (page-1)*DIRECTORY_PAGE_SIZE)) notFound()
  if (error) throw error

  type Row = PrintRequest & { category?: { name: string } | null; offers?: { id: string }[] }
  const rows = (requests ?? []) as unknown as Row[]
  const newHref = user ? '/requests/new' : '/login?redirectTo=/requests/new'
  const budget = (r: Row) => r.budget_min && r.budget_max ? `${formatPrice(r.budget_min, r.currency)} – ${formatPrice(r.budget_max, r.currency)}`
    : r.budget_min || r.budget_max ? formatPrice((r.budget_min ?? r.budget_max)!, r.currency) : null
  const chip = (active: boolean) => `inline-flex h-9 shrink-0 items-center rounded-md border px-4 text-sm font-medium transition-colors ${active ? 'border-gold bg-gold-soft text-gold' : 'border-line-strong bg-white text-ink hover:border-ink'}`

  return (
    <div className="request-directory mx-auto max-w-5xl px-4 py-6 sm:px-6 md:py-8">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4 border-b border-line pb-5">
        <div className="max-w-xl">
          <p className="eyebrow mb-3">Индивидуална изработка</p>
          <h1 className="text-[32px] leading-tight font-semibold tracking-[-0.02em] text-ink">Заявки за 3D печат</h1>
          <p className="mt-2 text-[15px] text-muted">Не намираш готово изделие? Опиши какво ти трябва и производителите ще предложат цена и срок.</p>
          <Link href="/category/uslugi" className="mt-2 inline-block text-sm font-medium text-ink underline underline-offset-4">Виж услугите за 3D печат</Link>
        </div>
        <ButtonLink href={newHref} leading={<Plus size={16} aria-hidden="true" />}>Публикувай заявка</ButtonLink>
      </header>

      {user && (
        <nav aria-label="Изглед" className="mb-5 flex gap-1 border-b border-line">
          {[{ key: 'open', label: 'Отворени заявки', href: '/requests' }, { key: 'mine', label: 'Моите заявки', href: '/requests?tab=mine' }].map(t => (
            <Link key={t.key} href={t.href} aria-current={tab === t.key ? 'page' : undefined}
              className={`-mb-px border-b-2 px-4 py-2.5 text-sm font-medium transition-colors ${tab === t.key ? 'border-ink text-ink' : 'border-transparent text-muted hover:text-ink'}`}>{t.label}</Link>
          ))}
        </nav>
      )}

      {tab === 'open' && categories && categories.length > 0 && (
        <nav aria-label="Категории" className="-mx-1 mb-6 flex gap-2 overflow-x-auto px-1 pb-1">
          <Link href="/requests" className={chip(!params.category)}>Всички</Link>
          {categories.map(c => <Link key={c.id} href={`/requests?category=${c.slug}`} className={chip(params.category === c.slug)}>{c.name}</Link>)}
        </nav>
      )}

      {rows.length > 0 ? (
        <ul className="space-y-3">
          {rows.map(r => {
            const offers = r.offers?.length
            return (
              <li key={r.id}>
                <Link href={`/requests/${r.id}`} className="block rounded-lg border border-line bg-white p-4 sm:p-5 transition-colors hover:border-line-strong">
                  <div className="flex items-start justify-between gap-3">
                    <h2 className="text-base font-medium leading-snug text-ink">{r.title}</h2>
                    <Badge variant={r.status === 'open' ? 'success' : r.status === 'assigned' ? 'info' : 'muted'}>{REQUEST_STATUS_LABELS[r.status as RequestStatus]}</Badge>
                  </div>
                  <p className="mt-2 line-clamp-2 text-sm text-muted">{r.description}</p>
                  <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-muted">
                    {r.category && <span>{r.category.name}</span>}
                    {budget(r) && <span className="tabular-nums">Бюджет {budget(r)}</span>}
                    {r.quantity && <span>{r.quantity} бр.</span>}
                    {r.city && <span className="inline-flex items-center gap-1"><MapPin size={12} aria-hidden="true" />{r.city}</span>}
                    {r.deadline && <span className="inline-flex items-center gap-1"><Clock size={12} aria-hidden="true" />до {formatDate(r.deadline)}</span>}
                    {offers !== undefined && <span className="font-medium text-ink">{offers} {offers === 1 ? 'оферта' : 'оферти'}</span>}
                    <span className="sm:ml-auto">{formatRelativeTime(r.created_at)}</span>
                  </p>
                </Link>
              </li>
            )
          })}
        </ul>
      ) : (
        <EmptyState
          title={tab === 'mine' ? 'Още нямаш публикувани заявки' : 'Няма отворени заявки'}
          description={tab === 'mine' ? 'Опиши какво търсиш и производителите ще ти изпратят оферти.' : 'Бъди първият, който публикува заявка.'}
          action={<ButtonLink href={newHref}>Публикувай заявка</ButtonLink>}
        />
      )}
      <DirectoryPagination path="/requests" params={{ category: params.category, tab: params.tab }} page={page} count={count ?? 0} />
    </div>
  )
}
