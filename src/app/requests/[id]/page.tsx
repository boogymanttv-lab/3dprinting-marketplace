import { cache } from 'react'
import { isPublicId, metaDescription } from '@/lib/seo'
import { createClient } from '@/lib/supabase/server'
import { notFound } from 'next/navigation'
import Link from 'next/link'
import Image from 'next/image'
import { formatPrice, formatDate, formatRelativeTime } from '@/lib/utils'
import { REQUEST_STATUS_LABELS, type RequestStatus } from '@/types'
import { ArrowLeft } from 'lucide-react'
import { Badge } from '@/components/ui/Badge'
import { OfferForm, OffersList } from './RequestActions'
import { DeleteRequestButton } from './DeleteRequestButton'
import type { Metadata } from 'next'

const SITE_URL = process.env.NEXT_PUBLIC_APP_URL ?? 'https://www.3dprintingbg.com'

const getRequest = cache(async (id: string) => {
  if (!isPublicId(id)) return null
  const supabase = await createClient()
  const { data, error } = await supabase.from('requests').select('*, category:categories(id, name, slug)').eq('id', id).maybeSingle()
  if (error) throw error
  return data
})

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params
  const request = await getRequest(id)

  if (!request) return { title: 'Заявката не е намерена', robots: { index: false, follow: false } }

  return {
    title: `${request.title} — Заяви поръчка`,
    description: metaDescription(request.description),
    alternates: { canonical: `${SITE_URL}/requests/${id}` },
    robots: { index: false, follow: true }, // индивидуалните заявки не са SEO-ценни, но остават достъпни
  }
}

export default async function RequestDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  const request = await getRequest(id)

  if (!request) notFound()

  const isBuyer = user?.id === request.buyer_id

  const { data: offers } = await supabase
    .from('request_offers')
    .select('*, shop:shops(id, name, slug, rating, review_count, logo_url)')
    .eq('request_id', id)
    .order('price', { ascending: true })

  // Ако потребителят има магазин, провери дали вече е предложил оферта
  let myShop: { id: string } | null = null
  let myOffer: { id: string } | null = null
  if (user && !isBuyer) {
    const { data: shop } = await supabase.from('my_shop').select('id').eq('owner_id', user.id).maybeSingle()
    myShop = shop
    if (shop) {
      const { data: offer } = await supabase
        .from('request_offers')
        .select('id')
        .eq('request_id', id)
        .eq('shop_id', shop.id)
        .maybeSingle()
      myOffer = offer
    }
  }

  const requestOpen = request.status === 'open'
  const budget = request.budget_min && request.budget_max
    ? `${formatPrice(request.budget_min, request.currency)} – ${formatPrice(request.budget_max, request.currency)}`
    : request.budget_min || request.budget_max ? formatPrice((request.budget_min ?? request.budget_max)!, request.currency) : null
  const facts: [string, string | null][] = [
    ['Категория', request.category?.name ?? null],
    ['Бюджет', budget],
    ['Количество', request.quantity ? `${request.quantity} бр.` : null],
    ['Град', request.city ?? null],
    ['Срок', request.deadline ? `до ${formatDate(request.deadline)}` : null],
    ['Публикувана', formatRelativeTime(request.created_at)],
  ]
  const note = 'rounded-xl border border-line bg-subtle p-5 text-center text-sm text-muted'

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 md:py-10">
      <nav aria-label="Навигация" className="mb-6 flex items-center gap-2 text-[13px] text-muted">
        <Link href="/requests" className="inline-flex items-center gap-1.5 hover:text-ink"><ArrowLeft size={14} aria-hidden="true" /> Всички заявки</Link>
      </nav>

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_400px]">
        <article>
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <Badge variant={request.status === 'open' ? 'success' : request.status === 'assigned' ? 'info' : 'muted'}>{REQUEST_STATUS_LABELS[request.status as RequestStatus]}</Badge>
            {isBuyer && requestOpen && <span className="sm:ml-auto"><DeleteRequestButton requestId={request.id} /></span>}
          </div>
          <h1 className="text-[28px] leading-tight font-semibold tracking-[-0.02em] text-ink">{request.title}</h1>
          {request.image_url && (
            <div className="relative mt-6 aspect-[16/10] overflow-hidden rounded-xl border border-line bg-subtle">
              <Image src={request.image_url} alt={request.title} fill sizes="(min-width: 1024px) 640px, 100vw" className="object-cover" />
            </div>
          )}
          <p className="mt-6 whitespace-pre-wrap text-[15px] leading-relaxed text-ink">{request.description}</p>
          <dl className="mt-8 grid grid-cols-2 gap-x-6 gap-y-4 rounded-xl border border-line p-5 text-sm sm:grid-cols-3">
            {facts.filter(([, v]) => v).map(([k, v]) => <div key={k}><dt className="text-muted">{k}</dt><dd className="mt-0.5 font-medium text-ink">{v}</dd></div>)}
          </dl>
        </article>

        <aside className="space-y-4 lg:sticky lg:top-24 lg:self-start">
          {isBuyer ? (
            <>
              <h2 className="text-lg font-semibold text-ink">Оферти <span className="font-normal text-muted tabular-nums">({offers?.length ?? 0})</span></h2>
              <OffersList offers={(offers ?? []) as unknown as Parameters<typeof OffersList>[0]['offers']} requestOpen={requestOpen} />
            </>
          ) : user ? (
            !myShop ? (
              <p className={note}>Само магазини могат да предлагат оферти. <Link href="/plans" className="font-medium text-ink underline underline-offset-2">Отвори магазин</Link>, за да участваш.</p>
            ) : !requestOpen ? (
              <p className={note}>Тази заявка вече е възложена.</p>
            ) : myOffer ? (
              <p className={note}>Вече изпрати оферта. Купувачът ще прегледа предложенията и ще избере.</p>
            ) : (
              <OfferForm requestId={request.id} shopId={myShop.id} currency={request.currency} />
            )
          ) : (
            <p className={note}><Link href={`/login?redirectTo=/requests/${id}`} className="font-medium text-ink underline underline-offset-2">Влез в профила си</Link>, за да предложиш оферта.</p>
          )}
        </aside>
      </div>
    </div>
  )
}
