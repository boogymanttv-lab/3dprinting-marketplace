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
import { FilesPanel, OfferComparison, OfferFormPro, OwnOfferThread, type CommentRow, type FileRow, type OfferRow, type RevisionRow } from './Manufacturing'
import { createAdminClient } from '@/lib/supabase/admin'
import { canReadRequestFiles } from '@/lib/manufacturing/server'
import { DELIVERY_LABELS, FINISHING_LABELS, MATERIAL_LABELS_MFG, QUALITY_LABELS, TECHNOLOGY_LABELS, manufacturingEnabled, type Material, type Technology } from '@/lib/manufacturing/spec'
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
  const mfg = manufacturingEnabled()
  // 006: extra data only while the manufacturing area is on; every read below is limited to the people who may see it.
  let files: FileRow[] = []
  let comments: Record<string, CommentRow[]> = {}
  let revisions: Record<string, RevisionRow[]> = {}
  let matches: { shop_id: string; name: string; slug: string; score: number; reasons: string[]; warnings: string[] }[] = []
  let why: { reasons: string[]; warnings: string[] } | undefined
  let ownOffer: (OfferRow & { pending: boolean }) | null = null
  if (mfg) {
    const admin = createAdminClient()
    if (user && await canReadRequestFiles(admin, user.id, id)) {
      const { data } = await admin.from('request_files').select('id, name, ext, kind, bytes').eq('request_id', id).eq('state', 'ready').order('created_at')
      files = (data ?? []) as FileRow[]
    }
    const offerIds = ((offers ?? []) as { id: string }[]).map(o => o.id)
    if (user && offerIds.length) {
      const { data: c } = await supabase.from('request_offer_comments').select('id, offer_id, author_id, body, created_at').in('offer_id', offerIds).order('created_at')
      comments = {}; for (const row of (c ?? []) as (CommentRow & { offer_id: string })[]) (comments[row.offer_id] ??= []).push(row)
      const { data: rv } = await admin.from('request_offer_revisions').select('offer_id, revision, snapshot').in('offer_id', offerIds).order('revision')
      revisions = {}; for (const row of (rv ?? []) as RevisionRow[]) (revisions[row.offer_id] ??= []).push(row)
    }
    if (isBuyer && requestOpen) {
      const { data: m } = await admin.from('request_matches').select('shop_id, score, reasons, warnings, shop:shops(name, slug)').eq('request_id', id).order('score', { ascending: false }).limit(8)
      matches = ((m ?? []) as unknown as { shop_id: string; score: number; reasons: string[]; warnings: string[]; shop: { name: string; slug: string } | { name: string; slug: string }[] | null }[]).flatMap(r => {
        const sh = Array.isArray(r.shop) ? r.shop[0] : r.shop; return sh ? [{ shop_id: r.shop_id, name: sh.name, slug: sh.slug, score: r.score, reasons: r.reasons, warnings: r.warnings }] : []
      })
    }
    if (myShop) {
      const { data: mm } = await supabase.from('request_matches').select('reasons, warnings').eq('request_id', id).eq('shop_id', myShop.id).maybeSingle()
      if (mm) why = { reasons: mm.reasons as string[], warnings: mm.warnings as string[] }
      if (myOffer) { const o = ((offers ?? []) as unknown as OfferRow[]).find(x => x.id === myOffer!.id); if (o) ownOffer = { ...o, pending: o.status === 'pending' } }
    }
  }
  const budget = request.budget_min && request.budget_max
    ? `${formatPrice(request.budget_min, request.currency)} – ${formatPrice(request.budget_max, request.currency)}`
    : request.budget_min || request.budget_max ? formatPrice((request.budget_min ?? request.budget_max)!, request.currency) : null
  const facts: [string, string | null][] = [
    ['Категория', request.category?.name ?? null],
    ['Бюджет', budget],
    ['Количество', request.quantity ? `${request.quantity} бр.` : null],
    ['Град', request.city ?? null],
    ['Срок', request.deadline ? `до ${formatDate(request.deadline)}` : null],
    ['Технология', request.technology ? TECHNOLOGY_LABELS[request.technology as Technology] : null],
    ['Материал', request.material ? MATERIAL_LABELS_MFG[request.material as Material] : null],
    ['Цвят', request.color ?? null],
    ['Качество', request.quality ? QUALITY_LABELS[request.quality] : null],
    ['Размери', request.size_x_mm ? `${request.size_x_mm} × ${request.size_y_mm} × ${request.size_z_mm} мм` : null],
    ['Довършване', request.finishing?.length ? (request.finishing as string[]).map(k => FINISHING_LABELS[k] ?? k).join(', ') : null],
    ['Доставка', request.delivery ? DELIVERY_LABELS[request.delivery] : null],
    ['Моделиране', request.needs_modeling ? 'Нужно е 3D моделиране' : null],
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
          {mfg && <FilesPanel files={files} />}
          {mfg && isBuyer && matches.length > 0 && (
            <section aria-label="Подходящи производители" className="mt-8">
              <h2 className="text-base font-semibold text-ink">Подходящи производители</h2>
              <p className="mt-1 text-[13px] text-muted">Подбрани по технология, материал, размери, капацитет, град и реални отзиви. Не са оферти и не включват цени.</p>
              <ul className="mt-3 divide-y divide-line rounded-xl border border-line">
                {matches.map(m => (
                  <li key={m.shop_id} className="px-4 py-3 text-sm">
                    <Link href={`/stores/${m.slug}`} className="font-medium text-ink hover:underline">{m.name}</Link>
                    <p className="mt-0.5 text-[13px] text-muted">{m.reasons.slice(0, 3).join(' · ')}{m.warnings.length ? ` — ${m.warnings[0]}` : ''}</p>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </article>

        <aside className="space-y-4 lg:sticky lg:top-24 lg:self-start">
          {isBuyer ? (
            <>
              <h2 className="text-lg font-semibold text-ink">Оферти <span className="font-normal text-muted tabular-nums">({offers?.length ?? 0})</span></h2>
              {mfg
                ? <OfferComparison requestId={request.id} requestOpen={requestOpen} offers={(offers ?? []) as unknown as OfferRow[]} comments={comments} revisions={revisions} me={user!.id} />
                : <OffersList offers={(offers ?? []) as unknown as Parameters<typeof OffersList>[0]['offers']} requestOpen={requestOpen} />}
            </>
          ) : user ? (
            !myShop ? (
              <p className={note}>Само магазини могат да предлагат оферти. <Link href="/plans" className="font-medium text-ink underline underline-offset-2">Отвори магазин</Link>, за да участваш.</p>
            ) : !requestOpen ? (
              <p className={note}>Тази заявка вече е възложена.</p>
            ) : mfg && myOffer && ownOffer?.pending ? (
              <div className="space-y-3">
                <OfferFormPro requestId={request.id} quantity={request.quantity ?? 1} why={why} existing={{ unit_price: ownOffer.unit_price, quantity: ownOffer.quantity, services: ownOffer.services ?? [], shipping_price: ownOffer.shipping_price ?? 0, eta_days: ownOffer.eta_days, message: ownOffer.message, price: ownOffer.price }} />
                <OwnOfferThread offerId={ownOffer.id} comments={comments[ownOffer.id] ?? []} me={user.id} closed={false} />
              </div>
            ) : myOffer ? (
              <p className={note}>Вече изпрати оферта. Купувачът ще прегледа предложенията и ще избере.</p>
            ) : mfg ? (
              <OfferFormPro requestId={request.id} quantity={request.quantity ?? 1} why={why} existing={null} />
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
