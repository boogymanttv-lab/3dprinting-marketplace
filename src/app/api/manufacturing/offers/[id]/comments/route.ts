import { MfgHttpError, UUID, mfgContext, mfgResponse, must } from '@/lib/manufacturing/server'

export const dynamic = 'force-dynamic'
/** Clarification between the buyer and the offering shop (max 1000 chars, 60 per offer, 20 per hour per author; closed once the offer is declined or the request closed). */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return mfgResponse(async () => {
    const { id } = await params
    if (!UUID.test(id)) throw new MfgHttpError(404, 'Not found')
    const { user, admin } = await mfgContext()
    const b = await request.json().catch(() => null) as { body?: unknown } | null
    const body = typeof b?.body === 'string' ? b.body.trim() : ''
    if (!body || body.length > 1000) throw new MfgHttpError(400, 'Съобщението трябва да е до 1000 знака.')
    const commentId = must(await admin.rpc('request_offer_comment_add', { p_offer: id, p_author: user.id, p_body: body })) as string
    return { id: commentId }
  }, 201)
}
