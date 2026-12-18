import 'server-only'
import { createClient } from '@supabase/supabase-js'
import { rankHits, searchTerms, type SearchHit } from './public-search'
import { createAdminClient } from './supabase/admin'

export async function searchPublic(q: string, limit = 8): Promise<SearchHit[]> {
  const terms = searchTerms(q)
  if (!terms.length) return []
  // Anonymous role and explicit public fields keep private records outside this endpoint.
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const n = Math.min(40, Math.max(1, limit))
  const filter = (fields: string[]) => fields.flatMap(f => terms.map(t => f + '.ilike.%' + t + '%')).join(',')
  const materials = ['pla','petg','abs','tpu','asa','nylon','resin','wood_fill','carbon_fiber','metal_powder'].filter(m => terms.includes(m))
  const listingSelect = 'id,title,material,shop:shops!inner(is_active)'
  const [listings, materialRows, shops, categories] = await Promise.all([
    db.from('listings').select(listingSelect).eq('is_active', true).eq('shop.is_active', true).or(filter(['title'])).limit(n),
    materials.length ? db.from('listings').select(listingSelect).eq('is_active', true).eq('shop.is_active', true).in('material', materials).limit(n) : Promise.resolve({ data: [], error: null }),
    db.from('shops_public').select('id,slug,name,city').eq('is_active', true).or(filter(['name','city'])).limit(n),
    db.from('categories').select('id,slug,name').or(filter(['name','slug'])).limit(n),
  ])
  const error = listings.error || materialRows.error || shops.error || categories.error
  if (error) throw new Error('Public search unavailable', { cause: error })
  const hits: SearchHit[] = [
    ...[...(listings.data ?? []), ...(materialRows.data ?? [])].map(r => ({ id: String(r.id), label: String(r.title), href: '/listings/' + r.id, kind: 'listing' as const, detail: String(r.material ?? '') })),
    ...(shops.data ?? []).map(r => ({ id: String(r.id), label: String(r.name), href: '/stores/' + encodeURIComponent(r.slug), kind: 'store' as const, detail: String(r.city ?? '') })),
    ...(categories.data ?? []).map(r => ({ id: String(r.id), label: String(r.name), href: '/category/' + encodeURIComponent(r.slug), kind: 'category' as const })),
  ]
  const ranked = rankHits(hits, terms, q)
  if (ranked.length >= n) return ranked
  // The restricted RPC uses pg_trgm for misspellings outside the curated vocabulary.
  const fuzzy = await createAdminClient().rpc('scale_search_fuzzy', { p_query: q, p_limit: n })
  if (fuzzy.error) return ranked // Search remains usable before the additive migration.
  const seen = new Set(ranked.map(h => h.kind + ':' + h.id))
  for (const row of (fuzzy.data ?? []) as SearchHit[]) {
    const key = row.kind + ':' + row.id
    if (!seen.has(key) && ['listing','store','category'].includes(row.kind)) {
      ranked.push({ id: row.id, label: row.label, href: row.href, kind: row.kind, detail: row.detail ?? undefined })
      seen.add(key)
    }
  }
  return ranked

}
