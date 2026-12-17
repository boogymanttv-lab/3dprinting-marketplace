import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { MAX_WEBHOOK_BYTES, parseResendEvent, verifySvixSignature } from '@/lib/email-webhook'

export const dynamic = 'force-dynamic'
const noStore = { 'Cache-Control': 'no-store' }

// D58: Resend delivery/bounce webhook. Inert (404) until RESEND_WEBHOOK_SECRET is configured. Order: size -> signature on the raw body -> parse -> database (idempotent by svix-id).
// 400 = bad signature/payload (not retried usefully), 2xx = handled or deliberately ignored, 500 = temporary (the provider retries with the same svix-id, which is safe).
export async function POST(request: Request) {
  const secret = process.env.RESEND_WEBHOOK_SECRET
  if (!secret) return new NextResponse(null, { status: 404, headers: noStore })
  const declared = Number(request.headers.get('content-length') ?? 0)
  if (declared > MAX_WEBHOOK_BYTES) return NextResponse.json({ error: 'too_large' }, { status: 413, headers: noStore })
  const raw = await request.text()
  if (raw.length > MAX_WEBHOOK_BYTES) return NextResponse.json({ error: 'too_large' }, { status: 413, headers: noStore })
  const id = request.headers.get('svix-id')
  const sig = verifySvixSignature(raw, { id, timestamp: request.headers.get('svix-timestamp'), signature: request.headers.get('svix-signature') }, secret)
  if (!sig.ok) { console.warn('[resend-webhook] rejected:', sig.reason); return NextResponse.json({ error: 'invalid_signature' }, { status: 400, headers: noStore }) }
  const ev = parseResendEvent(raw)
  if (ev === null) return NextResponse.json({ error: 'invalid_payload' }, { status: 400, headers: noStore })
  if (ev === 'ignored') return NextResponse.json({ ok: true, result: 'ignored' }, { headers: noStore })
  try {
    const { data, error } = await createAdminClient().rpc('email_event_apply', { p_svix: id, p_type: ev.type, p_msg: ev.messageId, p_occurred: ev.occurredAt, p_bounce: ev.bounceType, p_sub: ev.bounceSubtype })
    if (error) throw new Error('rpc')
    return NextResponse.json({ ok: true, result: data }, { headers: noStore })
  } catch { console.error('[resend-webhook] unavailable'); return NextResponse.json({ error: 'unavailable' }, { status: 500, headers: noStore }) }
}
