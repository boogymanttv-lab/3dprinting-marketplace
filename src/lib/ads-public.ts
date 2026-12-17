import { unstable_cache } from 'next/cache'
import { createAdminClient } from '@/lib/supabase/admin'
import { LISTINGS_TAG, SHOPS_TAG } from '@/lib/cache-sync'
import type { Listing } from '@/types'
import type { PublicAd } from '@/lib/ads'

/** 005J: what the public pages show. Only campaigns that are live right now (active/scheduled inside their window) are read; the result is cached for a minute. */
const live = (kind: string, slot: string) => createAdminClient().from('ad_campaigns')
  .select('id, listing_id, shop_id, title, advertiser, slot, image_url, image_alt, target_url')
  .eq('kind', kind).eq('slot', slot).in('status', ['active', 'scheduled'])
  .lte('starts_at', new Date().toISOString()).gt('ends_at', new Date().toISOString()).order('starts_at')

export interface PromotedListing { campaignId: string; listing: Listing }
export const getPromotedListings = unstable_cache(async (slot: string, limit = 4): Promise<PromotedListing[]> => {
  try {
    const { data } = await live('listing', slot).limit(limit)
    const rows = (data ?? []).filter(r => r.listing_id)
    if (!rows.length) return []
    const { data: listings } = await createAdminClient().from('listings')
      .select('*, shop:shops!inner(id, name, city, rating, is_active, created_at, verified_at, top_at, stripe_connect_charges_enabled), category:categories(id, name, slug)')
      .in('id', rows.map(r => r.listing_id)).eq('is_active', true).eq('shop.is_active', true).eq('is_request_order', false)
    const byId = new Map(((listings ?? []) as unknown as Listing[]).map(l => [l.id, l]))
    return rows.flatMap(r => { const l = byId.get(r.listing_id); return l ? [{ campaignId: r.id, listing: l }] : [] })
  } catch { return [] }
}, ['ads-promoted-listings'], { revalidate: 60, tags: [LISTINGS_TAG, SHOPS_TAG] })

export interface PromotedShop { campaignId: string; shop: { id: string; name: string; slug: string; logo_url: string | null; city: string | null; description: string | null; rating: number; review_count: number } }
export const getPromotedShops = unstable_cache(async (slot: string, limit = 3): Promise<PromotedShop[]> => {
  try {
    const { data } = await live('shop', slot).limit(limit)
    const rows = (data ?? []).filter(r => r.shop_id)
    if (!rows.length) return []
    const { data: shops } = await createAdminClient().from('shops').select('id, name, slug, logo_url, city, description, rating, review_count').in('id', rows.map(r => r.shop_id)).eq('is_active', true)
    const byId = new Map((shops ?? []).map(s => [s.id, s]))
    return rows.flatMap(r => { const s = byId.get(r.shop_id); return s ? [{ campaignId: r.id, shop: { ...s, rating: Number(s.rating ?? 0), review_count: s.review_count ?? 0 } }] : [] })
  } catch { return [] }
}, ['ads-promoted-shops'], { revalidate: 60, tags: [SHOPS_TAG] })

export const getBanner = unstable_cache(async (slot: string): Promise<PublicAd | null> => {
  try {
    const { data } = await live('banner', slot).limit(1)
    const r = data?.[0]
    return r?.image_url && r.target_url ? { id: r.id, title: r.title, advertiser: r.advertiser ?? '', slot: slot as PublicAd['slot'], image_url: r.image_url, image_alt: r.image_alt ?? '', target_url: r.target_url } : null
  } catch { return null }
}, ['ads-banner'], { revalidate: 60 })
