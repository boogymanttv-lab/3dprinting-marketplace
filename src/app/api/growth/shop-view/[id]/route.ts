import { createAdminClient } from '@/lib/supabase/admin'
import { acceptsGrowthView } from '@/lib/growth-view'

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!acceptsGrowthView(request) || !/^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i.test(id)) return new Response(null, { status: 400 })
  const { error } = await createAdminClient().rpc('growth_record_view', { p_shop: id })
  return new Response(null, { status: error ? 503 : 204 })
}
