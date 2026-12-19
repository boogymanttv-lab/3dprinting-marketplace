import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { NextResponse } from 'next/server'
import { syncPublicListings } from '@/lib/cache-sync'
import { notifyIndexNow } from '@/lib/indexnow'
import { publicListingPath } from '@/lib/indexnow-public'

// Archive / restore a listing of the caller's own shop.
//  - archive: is_active=false + archived_at (hidden, history kept; frees an active slot). Moderation columns are never touched.
//  - restore: is_active=true, archived_at=null, hidden_reason=null — limited by the database trigger (current plan, grace period, final limit).
//  - a listing returned by a moderator never goes online here: restoring an archived one only returns it to "За редакция".
export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: shop } = await supabase
    .from('my_shop')
    .select('id')
    .eq('owner_id', user.id)
    .maybeSingle()

  if (!shop) return NextResponse.json({ error: 'No shop' }, { status: 403 })

  const { data: listing } = await supabase
    .from('listings')
    .select('is_active, moderation_status, archived_at, hidden_reason')
    .eq('id', id)
    .eq('shop_id', shop.id)
    .maybeSingle()

  if (!listing) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const base0 = process.env.NEXT_PUBLIC_APP_URL ?? 'https://www.3dprintingbg.com'
  const admin = createAdminClient()
  const previouslyPublic = await publicListingPath(id)

  if (!listing.is_active && listing.moderation_status === 'flagged') {
    if (listing.archived_at) {
      const { error } = await admin.from('listings').update({ archived_at: null }).eq('id', id).eq('shop_id', shop.id)
      if (error) return NextResponse.json({ error: 'Обявата не беше обновена.' }, { status: 409 })
      return NextResponse.redirect(new URL('/dashboard/listings?status=needs_edit', base0), { status: 303 })
    }
    return NextResponse.redirect(new URL(`/dashboard/listings/${id}/edit`, base0), { status: 303 })
  }

  const update = listing.is_active
    ? { is_active: false, archived_at: new Date().toISOString(), hidden_reason: null, hidden_at: null }
    : { is_active: true, archived_at: null, hidden_reason: null, hidden_at: null }
  const { error } = await admin.from('listings').update(update).eq('id', id).eq('shop_id', shop.id)

  if (error) {
    if (error.message?.includes('лимитът')) return NextResponse.redirect(new URL('/dashboard/listings?limit=1', base0), { status: 303 })
    return NextResponse.json({ error: 'Обявата не беше обновена.' }, { status: 409 })
  }

  syncPublicListings({ listingId: id })
  notifyIndexNow([...previouslyPublic, ...await publicListingPath(id)])
  const referer = req.headers.get('referer') || `${base0}/dashboard/listings`
  return NextResponse.redirect(new URL(referer, base0), { status: 303 })
}
