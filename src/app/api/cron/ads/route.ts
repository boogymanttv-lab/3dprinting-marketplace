import { NextResponse } from 'next/server'
import { cronGate, noStore } from '@/lib/cron/auth'
import { tracked } from '@/lib/billing/scheduler'
import { adsEnabled } from '@/lib/ads'

export const dynamic = 'force-dynamic'
export const maxDuration = 30
// 005J: 404 unless PRINTINGBG_ADS=on. Bookkeeping only (scheduled -> active, expiry, lapsed approvals, purge of the daily visitor dedupe); the display itself follows the date window in RLS.
export async function GET(request: Request) {
  const denied = cronGate(request, { enabled: adsEnabled() })
  if (denied) return denied
  try {
    const report = await tracked('ads', async admin => { const r = await admin.rpc('ad_tick'); if (r.error) throw new Error('ad_tick'); return r.data as object })
    return NextResponse.json(report, { headers: noStore })
  } catch { console.error('[ads] tick unavailable'); return NextResponse.json({ error: 'unavailable' }, { status: 503, headers: noStore }) }
}
