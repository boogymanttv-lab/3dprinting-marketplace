import { NextResponse } from 'next/server'
import { getCurrentUserAndRole, hasMinRole } from '@/lib/admin-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { syncPublicListings } from '@/lib/cache-sync'
import { notifyIndexNow } from '@/lib/indexnow'
import { publicListingPath } from '@/lib/indexnow-public'

// Moderator or higher approves a listing that was returned for editing: the flag is cleared and the listing is
// published again. This is the only way a flagged listing becomes active (owners are blocked by migration 018).
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { user, role } = await getCurrentUserAndRole()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasMinRole(role, 'moderator')) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const admin = createAdminClient()
  const { data, error } = await admin.from('listings')
    .update({ is_active: true, moderation_status: 'active', moderation_note: null, flagged_by: null, flagged_at: null })
    .eq('id', id).eq('moderation_status', 'flagged').select('id').maybeSingle()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!data) return NextResponse.json({ error: 'Обявата не е за преглед.' }, { status: 404 })
  syncPublicListings({ listingId: id })
  notifyIndexNow(await publicListingPath(id))
  return NextResponse.json({ success: true })
}
