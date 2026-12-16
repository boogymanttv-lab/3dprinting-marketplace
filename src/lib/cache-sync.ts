import { revalidatePath, revalidateTag } from 'next/cache'

// One place that answers "a listing (or its visibility) changed: what must be rebuilt?".
//
// Why this exists (Mission 005G): public pages are cached on purpose (ISR `revalidate` of 60-300 s and `unstable_cache`
// entries for the heavy queries). Without on-demand invalidation a change only appears after the interval expires AND a
// following request has regenerated the page (stale-while-revalidate serves the OLD page once), i.e. 20-120 s and a
// manual reload. Every write to listings now calls `syncPublicListings` AFTER the database write succeeded.

// Tags are attached to the `unstable_cache` entries that read listings or shops (see `PUBLIC_LISTING_TAGS` users).
export const LISTINGS_TAG = 'public-listings'
export const SHOPS_TAG = 'public-shops'
export const PUBLIC_LISTING_TAGS = [LISTINGS_TAG] as const
export const PUBLIC_SHOP_TAGS = [SHOPS_TAG] as const

// ISR route cache entries (full route cache + the CDN copy that Vercel keeps for them). Dynamic segments use the
// `page` pattern so every category, city, store and listing page is marked stale in one call; a rebuilt page is
// produced lazily on the next request, so the load on Supabase stays that of normal traffic.
export const LISTING_DEPENDENT_PATHS: ReadonlyArray<readonly [string, 'page' | 'layout' | undefined]> = [
  ['/', undefined],
  ['/listings', undefined],
  ['/stores', undefined],
  ['/stores/[slug]', 'page'],
  ['/category/[slug]', 'page'],
  ['/grad/[slug]', 'page'],
  ['/listings/[id]', 'page'],
  ['/sitemap.xml', undefined],
]

export type SyncResult = { tags: number; paths: number; failed: number }

// `expire: 0` = the entry is dead immediately: the next request rebuilds it synchronously instead of serving the old copy once.
const NOW = { expire: 0 } as const

export function syncPublicListings(options: { listingId?: string | null; listingIds?: readonly string[] } = {}): SyncResult {
  let tags = 0, paths = 0, failed = 0
  const run = (fn: () => void, kind: 'tag' | 'path') => {
    try { fn(); if (kind === 'tag') tags++; else paths++ } catch (error) {
      // An invalidation failure must never fail the seller's action: the data is already saved and the ISR interval is the fallback.
      failed++; console.error('[cache-sync]', kind, error instanceof Error ? error.message : 'failed')
    }
  }
  for (const tag of [LISTINGS_TAG, SHOPS_TAG]) run(() => revalidateTag(tag, NOW), 'tag')
  for (const [path, type] of LISTING_DEPENDENT_PATHS) run(() => (type ? revalidatePath(path, type) : revalidatePath(path)), 'path')
  const ids = new Set([...(options.listingIds ?? []), ...(options.listingId ? [options.listingId] : [])])
  for (const id of ids) if (/^[0-9a-f-]{36}$/i.test(id)) run(() => revalidatePath(`/listings/${id}`), 'path')
  return { tags, paths, failed }
}

// Shop-level changes that alter what visitors see (shop activated/deactivated, rating, name).
export function syncPublicShops() {
  return syncPublicListings()
}
