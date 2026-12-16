import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { documentsWithLines } from '@/lib/billing/finance-views'
import { accountingCsv } from '@/lib/billing/invoice-format'

export const dynamic = 'force-dynamic'
/** T7 (seller): own ISSUED documents only. The shop is derived from the session, never from a parameter. */
export async function GET() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { data: shop } = await supabase.from('my_shop').select('id').eq('owner_id', user.id).maybeSingle()
  if (!shop) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  try {
    const docs = await documentsWithLines(createAdminClient(), { shopId: shop.id, issuedOnly: true })
    return new NextResponse(accountingCsv(docs), { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="documents.csv"', 'cache-control': 'no-store' } })
  } catch { return NextResponse.json({ error: 'Unavailable' }, { status: 503 }) }
}
