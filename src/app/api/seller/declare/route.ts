import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { parseDeclareInput } from '@/lib/foundation/seller'
import { recordAudit } from '@/lib/foundation/audit'
import { ruleEnabled } from '@/lib/foundation/rules'

/** The owner declares seller type and trader status against an ACTIVE versioned text. It never confirms the seller. */
export async function POST(request: Request) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!(await ruleEnabled('seller_type_form'))) return NextResponse.json({ error: 'Unavailable' }, { status: 409 })
  const input = parseDeclareInput(await request.json().catch(() => null))
  if (!input) return NextResponse.json({ error: 'Invalid' }, { status: 400 })
  const { error } = await supabase.rpc('seller_declare', {
    p_shop: input.shopId, p_type: input.sellerType, p_trader: input.declaredTrader, p_declaration: input.declarationId,
  })
  if (error) {
    const denied = /not_shop_owner|no_active_declaration/.test(error.message)
    await recordAudit({ actorId: user.id, actorRole: 'user', action: 'seller.declare', entityType: 'shop', entityId: input.shopId, outcome: denied ? 'denied' : 'error' })
    return NextResponse.json({ error: denied ? 'Forbidden' : 'Unavailable' }, { status: denied ? 403 : 503 })
  }
  await recordAudit({ actorId: user.id, actorRole: 'user', action: 'seller.declare', entityType: 'shop', entityId: input.shopId, metadata: { seller_type: input.sellerType, trader: input.declaredTrader } })
  return NextResponse.json({ ok: true })
}
