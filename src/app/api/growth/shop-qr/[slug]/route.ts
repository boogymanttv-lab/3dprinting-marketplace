import { toString } from 'qrcode'
import { createClient } from '@/lib/supabase/server'

export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  if (!/^[a-z0-9-]{1,100}$/.test(slug)) return new Response(null, { status: 404 })
  const client = await createClient()
  const { data } = await client.from('shops_public').select('slug').eq('slug', slug).eq('is_active', true).maybeSingle()
  if (!data) return new Response(null, { status: 404 })
  const svg = await toString(`https://www.3dprintingbg.com/stores/${data.slug}`, { type: 'svg', margin: 3 })
  return new Response(svg, { headers: { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'public, max-age=3600', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'" } })
}
