import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { syncPublicListings } from '@/lib/cache-sync'

// Re-activates the listings that were hidden because of the plan limit, as many as the current plan allows (newest first, the seller's
// choices first). Never touches listings the seller archived or a moderator returned. Idempotent.
export async function POST() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { data: shop } = await supabase.from('my_shop').select('id').eq('owner_id', user.id).maybeSingle()
  if (!shop) return NextResponse.json({ error: 'No shop' }, { status: 403 })
  const { data, error } = await createAdminClient().rpc('plan_transition_reactivate', { p_shop: shop.id })
  if (error) {
    console.error('[plan-transition/reactivate]', error.message)
    return NextResponse.json({ error: 'Обявите не бяха активирани.' }, { status: 500 })
  }
  syncPublicListings()
  return NextResponse.json({ success: true, reactivated: data })
}
