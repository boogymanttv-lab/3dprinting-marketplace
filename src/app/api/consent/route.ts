import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { parseConsentInput } from '@/lib/foundation/consent'

/** Records a consent decision (grant, refusal or withdrawal). It stores no IP address or user agent and works for visitors and users alike. */
export async function POST(request: Request) {
  const text = await request.text()
  if (text.length > 2000) return NextResponse.json({ error: 'Too large' }, { status: 413 })
  let body: unknown
  try { body = JSON.parse(text) } catch { return NextResponse.json({ error: 'Invalid' }, { status: 400 }) }
  const input = parseConsentInput(body)
  if (!input) return NextResponse.json({ error: 'Invalid' }, { status: 400 })
  const { data: { user } } = await (await createClient()).auth.getUser()
  if (input.purposes.includes('marketing_email') && (!user || input.purposes.length !== 1 || input.source !== 'account')) {
    return NextResponse.json({ error: 'Marketing preference requires an account' }, { status: 403 })
  }
  if (!user && !input.visitorId) return NextResponse.json({ error: 'Invalid' }, { status: 400 })
  const { error } = await createAdminClient().rpc('consent_record', {
    p_visitor: input.visitorId, p_subject: user?.id ?? null, p_purposes: input.purposes,
    p_decision: input.decision, p_version: input.textVersion, p_source: input.source,
  })
  if (error?.message?.includes('rate_limited')) return NextResponse.json({ error: 'Too many' }, { status: 429 })
  if (error) return NextResponse.json({ error: 'Unavailable' }, { status: 503 })
  return NextResponse.json({ ok: true })
}
