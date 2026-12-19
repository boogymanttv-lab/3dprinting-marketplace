import { NextResponse } from 'next/server'
import { getCurrentUserAndRole, hasMinRole } from '@/lib/admin-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { LISTING_REMOVAL_MESSAGES, removeListing } from '@/lib/listing-removal'
import { syncPublicListings } from '@/lib/cache-sync'
import { notifyIndexNow } from '@/lib/indexnow'
import { publicListingPath } from '@/lib/indexnow-public'

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { user, role } = await getCurrentUserAndRole()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasMinRole(role, 'operator')) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  try {
    const previouslyPublic = await publicListingPath(id)
    const result = await removeListing(createAdminClient(), id, null)
    if (result === 'not_found') return NextResponse.json({ error: LISTING_REMOVAL_MESSAGES.not_found, result }, { status: 404 })
    syncPublicListings({ listingId: id })
    notifyIndexNow(previouslyPublic)
    return NextResponse.json({ success: true, result, message: LISTING_REMOVAL_MESSAGES[result] })
  } catch (error) {
    console.error('[admin/listings/delete]', error)
    return NextResponse.json({ error: LISTING_REMOVAL_MESSAGES.error, result: 'error' }, { status: 500 })
  }
}
