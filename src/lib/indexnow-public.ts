import { createAdminClient } from '@/lib/supabase/admin'

function testSlug(slug: string) {
  return /(?:^|[-_])(?:test|fixture)(?:[-_]|$)/i.test(slug)
}

// Resolve only public, indexable records. Never accept a URL from a browser.
export async function publicListingPath(id: string): Promise<string[]> {
  if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id)) return []
  const { data } = await createAdminClient().from('listings')
    .select('id, shop:shops!inner(is_active,slug)')
    .eq('id', id).eq('is_active', true).eq('is_request_order', false)
    .eq('shop.is_active', true).maybeSingle()
  const shop = Array.isArray(data?.shop) ? data.shop[0] : data?.shop
  return data && shop?.slug && !testSlug(shop.slug) ? [`/listings/${data.id}`] : []
}

export async function publicShopPath(id: string): Promise<string[]> {
  const { data } = await createAdminClient().from('shops_public')
    .select('slug').eq('id', id).eq('is_active', true).maybeSingle()
  return data?.slug && !testSlug(data.slug) ? [`/stores/${data.slug}`] : []
}
