import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { CONSENT_TEXT_VERSION } from '@/lib/foundation/consent'
import { verifyUnsubscribeToken } from '@/lib/foundation/privacy'

/** G2: one-click unsubscribe (POST, also usable as RFC 8058 List-Unsubscribe-Post). Always works: withdrawing consent is never behind a rule switch. GET changes nothing. */
export async function POST(request: Request) {
  const url = new URL(request.url)
  let token = url.searchParams.get('t')
  if (!token) { const form = await request.formData().catch(() => null); token = (form?.get('t') as string | null) ?? null }
  const user = verifyUnsubscribeToken(token)
  if (!user) return NextResponse.json({ error: 'Invalid' }, { status: 400 })
  const { error } = await createAdminClient().rpc('consent_record', { p_visitor: null, p_subject: user, p_purposes: ['marketing_email'], p_decision: 'withdrawn', p_version: CONSENT_TEXT_VERSION, p_source: 'settings' })
  if (error && !error.message.includes('rate_limited')) return NextResponse.json({ error: 'Unavailable' }, { status: 503 })
  return NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } })
}
