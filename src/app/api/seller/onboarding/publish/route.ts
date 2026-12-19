import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { uuid } from '@/lib/foundation/legal-api'
import { notifyIndexNow } from '@/lib/indexnow'
import { publicShopPath } from '@/lib/indexnow-public'

export async function POST(request: Request) {
  const db = await createClient()
  const { data: { user } } = await db.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const body = await request.json().catch(() => null)
  const shop = uuid(body?.shopId)
  if (!shop) return NextResponse.json({ error: 'Invalid' }, { status: 400 })
  // The RPC checks ownership and the current declaration in the database.
  const { error } = await db.rpc('seller_onboarding_publish', { p_shop: shop })
  if (error) return NextResponse.json({ error: 'Декларацията и необходимите данни трябва да бъдат потвърдени.' }, { status: 409 })
  notifyIndexNow(await publicShopPath(shop))
  return NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } })
}
