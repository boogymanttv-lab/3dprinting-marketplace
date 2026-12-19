import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { removeListing } from '@/lib/listing-removal'
import { NextResponse } from 'next/server'
import { syncPublicListings } from '@/lib/cache-sync'
import { notifyIndexNow } from '@/lib/indexnow'
import { publicListingPath } from '@/lib/indexnow-public'

export async function POST(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  const base = process.env.NEXT_PUBLIC_APP_URL ?? 'https://www.3dprintingbg.com'
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.redirect(new URL('/login', base))

  // Verify ownership
  const { data: shop } = await supabase
    .from('my_shop')
    .select('id')
    .eq('owner_id', user.id)
    .maybeSingle()

  if (!shop) return NextResponse.redirect(new URL('/dashboard', base))
  const previouslyPublic = await publicListingPath(id)

  // Delete when nothing refers to the listing, otherwise archive it. Scoped to the owner's shop.
  let outcome: string
  try {
    outcome = await removeListing(createAdminClient(), id, shop.id)
  } catch (error) {
    console.error('[listings/delete]', error)
    outcome = 'error'
  }

  syncPublicListings({ listingId: id })
  if (outcome === 'deleted' || outcome === 'archived') notifyIndexNow(previouslyPublic)
  const target = new URL('/dashboard/listings', base)
  target.searchParams.set('removed', outcome)
  return NextResponse.redirect(target, { status: 303 })
}
