import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { ListingCard } from '@/components/listings/ListingCard'
import { CatalogListImpression } from '@/components/analytics/CatalogAnalytics'
import type { Listing } from '@/types'
import type { Metadata } from 'next'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { robots: { index: false, follow: false } }

export default async function FavoritesPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login?redirectTo=/favorites')

  const { data: favorites } = await supabase
    .from('favorites')
    .select('listing_id, listing:listings(*, shop:shops(id, name, city, rating), category:categories(id, name, slug))')
    .eq('user_id', user.id)
    .order('created_at', { ascending: false })

  const listings = (favorites
    ?.map(f => Array.isArray(f.listing) ? f.listing[0] : f.listing)
    .filter(Boolean) ?? []) as unknown as Listing[]

  return (
    <div className="max-w-6xl mx-auto px-4 py-8">
      <div className="flex items-center gap-3 mb-8">
        <Link href="/" className="p-2 rounded-lg"
          style={{ background: 'var(--bg3)', color: 'var(--text)', textDecoration: 'none' }}>
          <ArrowLeft size={18} />
        </Link>
        <div>
          <h1 className="text-2xl font-black">Любими обяви</h1>
          <p className="text-sm mt-0.5" style={{ color: 'var(--muted)' }}>
            {listings?.length ?? 0} запазени обяви
          </p>
        </div>
      </div>

      {!listings || listings.length === 0 ? (
        <div className="rounded-2xl border p-16 text-center"
          style={{ background: 'var(--card)', borderColor: 'var(--border)' }}>
          <p className="font-bold text-lg mb-1">Нямаш любими обяви</p>
          <p className="text-sm mb-6" style={{ color: 'var(--muted)' }}>
            Натисни сърцето на обява за да я запазиш тук
          </p>
          <Link href="/"
            className="inline-flex px-6 py-3 rounded-xl text-sm font-bold"
            style={{ background: 'var(--accent)', color: 'var(--on-accent)', textDecoration: 'none' }}>
            Разгледай обяви
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
          <CatalogListImpression list="favorites" ids={listings.map(listing => listing.id)} />
          {listings.map((listing, index) => (
            <ListingCard key={listing.id} listing={listing} list="favorites" index={index} />
          ))}
        </div>
      )}
    </div>
  )
}
