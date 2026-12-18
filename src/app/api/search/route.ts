import { NextResponse } from 'next/server'
import { searchPublic } from '@/lib/public-search-server'
import { createRateLimiter } from '@/lib/ads'

const allow = createRateLimiter(60, 60_000)
export async function GET(request: Request) {
  // Best-effort per-instance protection; Vercel supplies the proxy header.
  const ip = request.headers.get('x-vercel-forwarded-for')?.split(',')[0].trim() ?? 'local'
  if (!allow(ip)) return NextResponse.json({ hits: [] }, { status: 429, headers: { 'Retry-After': '60' } })
  const q = new URL(request.url).searchParams.get('q')?.trim() ?? ''
  if (q.length < 3 || q.length > 120) return NextResponse.json({ hits: [] })
  try {
    return NextResponse.json({ hits: (await searchPublic(q, 6)).slice(0, 9) }, { headers: { 'Cache-Control': 'no-store' } })
  } catch {
    return NextResponse.json({ hits: [] }, { status: 503 })
  }
}
