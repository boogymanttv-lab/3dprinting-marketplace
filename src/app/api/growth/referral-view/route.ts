import { acceptsGrowthView } from '@/lib/growth-view'
import { REFERRAL_CODE, SHOP_SLUG } from '@/lib/referrals'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { createHmac } from 'node:crypto'
import { createRateLimiter, visitorKey } from '@/lib/ads'

// Best-effort per-instance abuse limit complements the database's per-code cap.
const perVisitor = createRateLimiter(12, 60_000)

export async function POST(request: Request) {
  if (!acceptsGrowthView(request)) return new Response(null, { status: 403 })
  const length = Number(request.headers.get('content-length') ?? 0)
  if (length > 256) return new Response(null, { status: 413 })
  const raw = await request.text()
  if (raw.length > 256) return new Response(null, { status: 413 })
  let body: { code?: unknown; shop?: unknown; token?: unknown }
  try { body = JSON.parse(raw) } catch { return new Response(null, { status: 400 }) }
  if (!body || typeof body.code !== 'string' || !REFERRAL_CODE.test(body.code)
    || typeof body.token !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(body.token)
    || (body.shop != null && (typeof body.shop !== 'string' || !SHOP_SLUG.test(body.shop)))) return new Response(null, { status: 400 })
  const secret = process.env.CRON_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || ''
  if (secret.length < 16) return new Response(null, { status: 503 })
  const ip = (request.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || 'unknown'
  const agent = (request.headers.get('user-agent') ?? '').slice(0, 200)
  const visitor = visitorKey(createHmac, secret, ip, agent, new Date().toISOString().slice(0, 10))
  if (!perVisitor(visitor)) return new Response(null, { status: 429 })
  const client = await createClient()
  const { data: { user } } = await client.auth.getUser()
  const { error } = await createAdminClient().rpc('growth_record_referral_view', {
    p_code: body.code, p_shop: body.shop ?? null, p_viewer: user?.id ?? null, p_token: body.token,
  })
  return new Response(null, { status: error ? 503 : 204 })
}
