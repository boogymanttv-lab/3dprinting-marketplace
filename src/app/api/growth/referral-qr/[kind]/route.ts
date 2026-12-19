import { toBuffer, toString } from 'qrcode'
import { createClient } from '@/lib/supabase/server'
import { REFERRAL_CODE, SHOP_SLUG, referralUrl } from '@/lib/referrals'

export async function GET(request: Request, { params }: { params: Promise<{ kind: string }> }) {
  const { kind } = await params
  const format = new URL(request.url).searchParams.get('format') ?? 'svg'
  if (!['personal', 'shop'].includes(kind) || !['svg', 'png'].includes(format)) return new Response(null, { status: 400 })
  const client = await createClient()
  const { data: { user } } = await client.auth.getUser()
  if (!user) return new Response(null, { status: 401 })
  const { data: ref } = await client.rpc('growth_my_referral')
  const code = (ref as { code?: string } | null)?.code
  if (!code || !REFERRAL_CODE.test(code)) return new Response(null, { status: 404 })
  let slug: string | undefined
  if (kind === 'shop') {
    const { data } = await client.from('my_shop').select('slug,is_active').eq('owner_id', user.id).maybeSingle()
    if (!data?.is_active || !SHOP_SLUG.test(data.slug)) return new Response(null, { status: 404 })
    slug = data.slug
  }
  const url = referralUrl(code, slug)
  const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
    'Content-Disposition': 'inline; filename="3dprintingbg-referral-' + kind + '.' + format + '"' }
  if (format === 'png') {
    const png = await toBuffer(url, { type: 'png', width: 2048, margin: 4, errorCorrectionLevel: 'M' })
    return new Response(new Uint8Array(png), { headers: { ...headers, 'Content-Type': 'image/png' } })
  }
  const svg = await toString(url, { type: 'svg', margin: 4, errorCorrectionLevel: 'M' })
  return new Response(svg, { headers: { ...headers, 'Content-Type': 'image/svg+xml', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'" } })
}
