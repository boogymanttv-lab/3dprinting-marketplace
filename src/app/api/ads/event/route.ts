import { NextResponse } from 'next/server'
import { createHmac } from 'node:crypto'
import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { optionalCookieAllowed } from '@/lib/browser-privacy'
import { createRateLimiter, visitorKey } from '@/lib/ads'

// Ad counters. Protection against manipulation (005J):
//  - one impression and one click per visitor and day: the database keeps only a salted HMAC of (ip, user agent, day) - not reversible without the server secret, purged after 3 days;
//  - a click only counts after the same visitor's impression; clicks never exceed impressions (database);
//  - the campaign owner's own views and clicks (signed in) are never counted;
//  - per-visitor and per-campaign rate limits; payload size limit; only live campaigns are counted.
const perVisitor = createRateLimiter(10, 60_000)
const perCampaign = createRateLimiter(600, 60_000)
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function POST(request: Request) {
  if (!optionalCookieAllowed('advertising', request.headers.get('cookie') ?? '')) return new NextResponse(null, { status: 204 })
  const length = Number(request.headers.get('content-length') ?? '0')
  if (length > 512) return new NextResponse(null, { status: 413 })
  const body = await request.json().catch(() => null) as { id?: unknown; kind?: unknown } | null
  if (!body || typeof body.id !== 'string' || !UUID.test(body.id) || (body.kind !== 'impression' && body.kind !== 'click')) return new NextResponse(null, { status: 400 })
  const secret = process.env.CRON_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || ''
  if (secret.length < 16) return new NextResponse(null, { status: 204 })
  const ip = (request.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || 'unknown'
  const ua = (request.headers.get('user-agent') ?? '').slice(0, 200)
  const day = new Date().toISOString().slice(0, 10)
  const visitor = visitorKey(createHmac, secret, ip, ua, day)
  if (!perVisitor(visitor + body.kind) || !perCampaign(body.id + body.kind)) return new NextResponse(null, { status: 429 })

  const admin = createAdminClient()
  if ((request.headers.get('cookie') ?? '').includes('sb-')) {
    const { data: { user } } = await (await createClient()).auth.getUser()
    if (user) {
      const { data: own } = await admin.from('ad_campaigns').select('owner_id').eq('id', body.id).maybeSingle()
      if (own?.owner_id === user.id) return new NextResponse(null, { status: 204 })
    }
  }
  const { error } = await admin.rpc('record_ad_event_v2', { p_campaign: body.id, p_kind: body.kind, p_visitor: visitor })
  return new NextResponse(null, { status: error ? 500 : 204 })
}
