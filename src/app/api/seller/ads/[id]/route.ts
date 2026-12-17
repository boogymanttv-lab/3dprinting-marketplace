import { adResponse, AdHttpError, must, sellerContext } from '@/lib/ads-server'

export const dynamic = 'force-dynamic'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// The seller can only submit his draft for review or cancel it. Approval, payment and activation are never in the seller's hands.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return adResponse(async () => {
    const { id } = await params
    const { user, admin } = await sellerContext()
    const body = await request.json().catch(() => null) as { action?: unknown } | null
    if (!UUID.test(id) || (body?.action !== 'submit' && body?.action !== 'cancel')) throw new AdHttpError(400, 'Невалидна заявка.')
    must(await admin.rpc(body.action === 'submit' ? 'ad_campaign_submit' : 'ad_campaign_cancel', { p_id: id, p_owner: user.id }))
    return { success: true }
  })
}
