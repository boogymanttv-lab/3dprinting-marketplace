import { NextResponse } from 'next/server'
import { createHash } from 'node:crypto'
import { createAdminClient } from '@/lib/supabase/admin'
import { createRateLimiter } from '@/lib/ads'

// Aggregate ad counters. Stores only a per-campaign daily total: no IP, no user id, no cookie. The IP is used
// for an in-memory limit only (hashed with a per-process salt, never persisted).
const salt = Math.random().toString(36)
const perVisitor = createRateLimiter(30, 60_000)
const perCampaign = createRateLimiter(600, 60_000)
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function POST(request: Request) {
  const length = Number(request.headers.get('content-length') ?? '0')
  if (length > 512) return new NextResponse(null, { status: 413 })
  const body = await request.json().catch(() => null) as { id?: unknown; kind?: unknown } | null
  if (!body || typeof body.id !== 'string' || !UUID.test(body.id) || (body.kind !== 'impression' && body.kind !== 'click')) {
    return new NextResponse(null, { status: 400 })
  }
  const ip = (request.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || 'unknown'
  const visitor = createHash('sha256').update(salt + ip + body.kind).digest('hex').slice(0, 16)
  if (!perVisitor(visitor) || !perCampaign(body.id + body.kind)) return new NextResponse(null, { status: 429 })

  const { error } = await createAdminClient().rpc('record_ad_event', { p_campaign: body.id, p_kind: body.kind })
  return new NextResponse(null, { status: error ? 500 : 204 })
}
