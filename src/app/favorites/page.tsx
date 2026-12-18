import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import { Heart } from 'lucide-react'
import Link from 'next/link'
import { DashboardHeader } from '@/components/dashboard/PageHeader'
import { ButtonLink } from '@/components/ui/Button'
import { EmptyState } from '@/components/ui/States'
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
    .select('listing_id, listing:listings(*, shop:shops(id, name, city, rating, created_at, verified_at, top_at, stripe_connect_charges_enabled), category:categories(id, name, slug))')
    .eq('user_id', user.id)
    .order('created_at', { ascending: false })

  const listings = (favorites
    ?.map(f => Array.isArray(f.listing) ? f.listing[0] : f.listing)
    .filter(Boolean) ?? []) as unknown as Listing[]

  // Hidden or archived listings stay in the list (so nothing disappears silently) but are separated and marked.
  const available = listings.filter(l => l.is_active)
  const unavailable = listings.filter(l => !l.is_active)

  return (
    <div className="max-w-6xl">
      <DashboardHeader
        title="Любими"
        description={listings.length === 0 ? 'Запази обяви, за да ги намериш лесно по-късно.' : `${available.length} налични${unavailable.length ? ` · ${unavailable.length} вече недостъпни` : ''}`}
        actions={<ButtonLink href="/listings" variant="secondary">Към каталога</ButtonLink>}
      />

      <p className="mb-5 text-sm"><Link href="/account/growth" className="underline">Следвани магазини и запазени търсения</Link></p>
      {listings.length === 0 ? (
        <EmptyState
          icon={<Heart size={22} aria-hidden="true" />}
          title="Още нямаш любими"
          description="Натисни сърцето на обява, за да я запазиш тук."
          action={<ButtonLink href="/listings">Разгледай каталога</ButtonLink>}
        />
      ) : (
        <div className="space-y-10">
          {available.length > 0 && (
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 xl:grid-cols-5">
              <CatalogListImpression list="favorites" ids={available.map(listing => listing.id)} />
              {available.map((listing, index) => (
                <li key={listing.id}><ListingCard headingLevel="h2" listing={listing} list="favorites" index={index} /></li>
              ))}
            </ul>
          )}
          {unavailable.length > 0 && (
            <section aria-labelledby="fav-unavailable">
              <h2 id="fav-unavailable" className="mb-1 text-lg font-semibold text-ink">Недостъпни</h2>
              <p className="mb-4 text-sm text-muted">Продавачът е архивирал или скрил тези обяви.</p>
              <ul className="grid grid-cols-2 gap-3 opacity-60 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 xl:grid-cols-5">
                {unavailable.map((listing, index) => (
                  <li key={listing.id}><ListingCard listing={listing} list="favorites" index={index} /></li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </div>
  )
}
