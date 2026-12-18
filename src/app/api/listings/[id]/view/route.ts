import { createAdminClient } from '@/lib/supabase/admin'
import { acceptsGrowthView } from '@/lib/growth-view'

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!acceptsGrowthView(request) || !/^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i.test(id)) return new Response(null, { status: 400 })
  const admin = createAdminClient()
  const { data: listing, error: lookupError } = await admin.from('listings').select('shop_id').eq('id', id).eq('is_active', true).maybeSingle()
  if (lookupError) return new Response(null, { status: 503 })
  if (!listing) return new Response(null, { status: 404 })
  const { error } = await admin.rpc('growth_record_view', { p_shop: listing.shop_id, p_listing: id })
  return new Response(null, { status: error ? 503 : 204 })
}
