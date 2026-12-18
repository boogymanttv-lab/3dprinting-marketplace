import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { shopTransition } from '@/lib/plans/transition'
import { syncPublicListings } from '@/lib/cache-sync'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// The seller picks which listings stay active when the new limit starts. Only the shop owner, only during the real grace period;
// the database validates that every listing belongs to the shop, is not archived or returned by a moderator, and fits the future limit.
export async function POST(request: Request) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { data: shop } = await supabase.from('my_shop').select('id').eq('owner_id', user.id).maybeSingle()
  if (!shop) return NextResponse.json({ error: 'No shop' }, { status: 403 })
  const body = await request.json().catch(() => null)
  const ids: unknown = body?.listingIds
  if (!Array.isArray(ids) || ids.length > 500 || !ids.every((id): id is string => typeof id === 'string' && UUID.test(id))) {
    return NextResponse.json({ error: 'Невалиден избор.' }, { status: 400 })
  }
  const admin = createAdminClient()
  const transition = await shopTransition(admin, shop.id)
  if (!transition || !['grace', 'awaiting_availability'].includes(transition.phase)) return NextResponse.json({ error: 'В момента няма преходен период.' }, { status: 409 })
  const { error } = await admin.rpc('plan_transition_choose', { p_shop: shop.id, p_listings: ids })
  if (error) {
    const known = /повече обяви|Невалидна|Duplicate/.test(error.message)
    if (!known) console.error('[plan-transition/choose]', error.message)
    return NextResponse.json({ error: known ? error.message.replace('Duplicate listing in selection', 'Обява е избрана два пъти.') : 'Изборът не беше запазен.' }, { status: known ? 400 : 500 })
  }
  syncPublicListings()
  return NextResponse.json({ success: true, chosen: ids.length })
}
