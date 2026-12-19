'use client'

import Link from 'next/link'
import { ProductImage } from '@/components/listings/ProductImage'
import { MATERIAL_LABELS, type Listing } from '@/types'
import { formatPrice } from '@/lib/utils'
import { activePromoRank } from '@/lib/credits'
import { MapPin, Package } from 'lucide-react'
import { FavoriteButton } from './FavoriteButton'
import { CornerShopBadge } from '@/components/shops/ShopBadge'
import { trackCatalogSelection, type CatalogList } from '@/lib/analytics'

interface ListingCardProps {
  listing: Listing
  list: CatalogList
  index: number
  /** Heading level of the title: h2 when the cards sit directly under the page's h1, h3 under a section h2. */
  headingLevel?: 'h2' | 'h3'
}

export function ListingCard({ listing, list, index, headingLevel: Heading = 'h3' }: ListingCardProps) {
  const mainImage = listing.images?.[0]
  const rank = activePromoRank(listing)   // 0 няма, 1 промо, 2 VIP, 3 ТОП

  // Promoted placements stay visible but quiet: a small label, no coloured frames or glows.
  const badge = rank === 3
    ? { text: 'ТОП', className: 'bg-ink text-white' }
    : rank === 2
      ? { text: 'VIP', className: 'bg-gold text-white' }
      : (rank === 1 || listing.is_featured)
        ? { text: 'Промо', className: 'bg-white text-ink border border-line' }
        : null

  return (
    <article className="group relative flex h-full flex-col overflow-hidden rounded-xl border border-line bg-white shadow-xs transition-[border-color,box-shadow] hover:border-gold/40 hover:shadow-raised">
        <div className="relative flex aspect-[4/3] storefront-card-image shrink-0 items-center justify-center overflow-hidden bg-subtle">
          {mainImage ? (
            <ProductImage src={mainImage} alternatives={listing.images?.slice(1)} alt={listing.title}
              sizes="(min-width: 1280px) 280px, (min-width: 1024px) 25vw, (min-width: 640px) 33vw, calc((100vw - 48px) / 2)"
              className="object-cover transition-transform duration-500 group-hover:scale-[1.02]" />
          ) : (
            <Package size={28} strokeWidth={1.25} className="text-line-strong" aria-hidden="true" />
          )}

          {badge && (
            <span className={`absolute top-2.5 left-2.5 rounded-md px-2 py-0.5 font-mono text-[11px] font-medium tracking-wide ${badge.className}`}>
              {badge.text}
            </span>
          )}

          <CornerShopBadge shop={listing.shop} className="top-2.5 right-12" />
          <FavoriteButton listingId={listing.id} />
        </div>

        <div className="flex flex-1 flex-col p-3.5 sm:p-4">
          <Heading className="mb-1 line-clamp-2 min-h-[2.5rem] text-[14px] leading-snug font-bold text-ink sm:text-[16px]">
            <Link prefetch={false} href={`/listings/${listing.id}`}
              onNavigate={() => trackCatalogSelection(list, listing.id, index)}
              className="after:absolute after:inset-0 after:z-10 focus-visible:after:outline-2 focus-visible:after:outline-gold">
              {listing.title}
            </Link>
          </Heading>

          <p className="mb-3 text-[19px] font-bold tracking-tight text-ink">
            {formatPrice(listing.price, listing.currency)}
          </p>

          <div className="mt-auto flex items-center justify-between gap-2 border-t border-line pt-3 text-xs text-muted">
            <span className="truncate">{listing.shop?.name ?? '—'}</span>
            {listing.city && (
              <span className="flex shrink-0 items-center gap-1">
                <MapPin size={12} aria-hidden="true" />
                {listing.city}
              </span>
            )}
          </div>

          {listing.material && (
            <span className="mt-2.5 self-start rounded-md bg-sand px-2 py-0.5 font-mono text-[11px] font-medium text-ink">
              {MATERIAL_LABELS[listing.material]}
            </span>
          )}
        </div>
    </article>
  )
}
