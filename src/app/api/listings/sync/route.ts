import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { syncPublicListings, syncPublicShops } from '@/lib/cache-sync'
import { notifyIndexNow } from '@/lib/indexnow'
import { publicListingPath, publicShopPath } from '@/lib/indexnow-public'

// The seller's browser writes new and edited listings straight to the database. Right after a successful write it calls this
// endpoint so the cached public pages are rebuilt now instead of when their interval expires. Only the owner of the listing
// can trigger it, so it cannot be used to flush the cache at will.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function POST(request: Request) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const body = await request.json().catch(() => null)
  // 005H: the seller saved the shop's public data (name, description, city, logo, banner) in the browser: rebuild the shop pages.
  if (body?.shop === true) {
    const { data: own } = await supabase.from('my_shop').select('id').eq('owner_id', user.id).maybeSingle()
    if (!own) return NextResponse.json({ error: 'No shop' }, { status: 403 })
    notifyIndexNow(await publicShopPath(own.id))
    return NextResponse.json({ success: true, ...syncPublicShops() })
  }
  const listingId = typeof body?.listingId === 'string' && UUID.test(body.listingId) ? body.listingId : null
  if (!listingId) return NextResponse.json({ error: 'Невалидна обява.' }, { status: 400 })

  const { data: shop } = await supabase.from('my_shop').select('id').eq('owner_id', user.id).maybeSingle()
  if (!shop) return NextResponse.json({ error: 'No shop' }, { status: 403 })
  const { data: listing } = await createAdminClient().from('listings').select('id').eq('id', listingId).eq('shop_id', shop.id).maybeSingle()
  if (!listing) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  notifyIndexNow(await publicListingPath(listingId))
  return NextResponse.json({ success: true, ...syncPublicListings({ listingId }) })
}
