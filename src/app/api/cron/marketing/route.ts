import { NextResponse } from 'next/server'
import { cronGate, noStore } from '@/lib/cron/auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { drainMarketing } from '@/lib/marketing-worker'

export const dynamic = 'force-dynamic'
export const maxDuration = 30

export async function GET(request: Request) {
  const enabled = process.env.PRINTINGBG_MARKETING_MAIL === 'on' && process.env.PRINTINGBG_EMAIL_BUDGET === 'on'
  const denied = cronGate(request, { enabled })
  if (denied) return denied
  try {
    const report = await drainMarketing(createAdminClient(), process.env.STRIPE_MODE === 'sandbox'
      ? async (_message, key) => 'sandbox-' + key : undefined)
    return NextResponse.json(report, { headers: noStore })
  } catch {
    console.error('[marketing-queue] unavailable')
    return NextResponse.json({ error: 'unavailable' }, { status: 503, headers: noStore })
  }
}
