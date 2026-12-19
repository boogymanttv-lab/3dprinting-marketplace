import Image from 'next/image'
import Link from 'next/link'
import { MapPin, Star } from 'lucide-react'
import { ListingCard } from '@/components/listings/ListingCard'
import { Container } from '@/components/ui/Layout'
import type { CatalogList } from '@/lib/analytics'
import { SponsoredFrame } from './Sponsored'
import type { PromotedListing, PromotedShop } from '@/lib/ads-public'

/** Promoted listings: same card as the catalog, labelled "Реклама". Renders nothing without a live campaign. */
export function PromotedListings({ items, list = 'marketplace', title = 'Промотирани обяви' }: { items: PromotedListing[]; list?: CatalogList; title?: string }) {
  if (!items.length) return null
  return (
    <section aria-label={title} className="mb-8">
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
        {items.map((p, i) => <li key={p.campaignId}><SponsoredFrame campaignId={p.campaignId}><ListingCard listing={p.listing} list={list} index={i} /></SponsoredFrame></li>)}
      </ul>
    </section>
  )
}

export function ShopPromoCard({ shop }: { shop: PromotedShop['shop'] }) {
  return (
    <Link prefetch={false} href={`/stores/${shop.slug}`} className="group flex h-full flex-col rounded-xl border border-line bg-white p-5 transition-[border-color,box-shadow] duration-200 hover:border-line-strong hover:shadow-raised">
      <div className="flex items-center gap-3">
        <span className="relative flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-subtle text-sm font-semibold text-ink">
          {shop.logo_url ? <Image src={shop.logo_url} alt="" fill sizes="48px" className="object-cover" /> : shop.name.slice(0, 1).toUpperCase()}
        </span>
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold text-ink group-hover:underline">{shop.name}</span>
          <span className="mt-0.5 flex items-center gap-3 text-xs text-muted">
            {shop.city && <span className="inline-flex items-center gap-1"><MapPin size={12} aria-hidden="true" />{shop.city}</span>}
            {shop.review_count > 0 && <span className="inline-flex items-center gap-1"><Star size={12} aria-hidden="true" />{shop.rating.toFixed(1)} ({shop.review_count})</span>}
          </span>
        </span>
      </div>
      {shop.description && <p className="mt-3 line-clamp-2 text-sm text-muted">{shop.description}</p>}
    </Link>
  )
}

/** Promoted shops, labelled "Реклама". */
export function PromotedShops({ items, title = 'Промотирани магазини', wrap = true }: { items: PromotedShop[]; title?: string; wrap?: boolean }) {
  if (!items.length) return null
  const list = (
    <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {items.map(p => <li key={p.campaignId}><SponsoredFrame campaignId={p.campaignId}><ShopPromoCard shop={p.shop} /></SponsoredFrame></li>)}
    </ul>
  )
  return wrap ? <section aria-label={title} className="border-t border-line bg-white py-8"><Container>{list}</Container></section> : <section aria-label={title} className="mb-8">{list}</section>
}
