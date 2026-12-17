import { NextResponse } from 'next/server'
import { cronGate, noStore } from '@/lib/cron/auth'
import { tracked } from '@/lib/billing/scheduler'
import { ruleEnabled } from '@/lib/foundation/rules'
import { runVerificationSweep } from '@/lib/foundation/seller-verification'

export const dynamic = 'force-dynamic'
export const maxDuration = 30
// D52: 404 unless PRINTINGBG_SELLER_VERIFICATION=true (and CRON_SECRET); does nothing while the legal_rules switch `seller_confirmation` is off. Re-evaluates open cases from the Stripe state that
// connect-sync already mirrors, sends the 15/7/1-day reminders, flags overdue cases for an administrator and queues the notices. It never restricts a shop. Idempotent.
export async function GET(request: Request) {
  const denied = cronGate(request, { enabled: process.env.PRINTINGBG_SELLER_VERIFICATION === 'true' })
  if (denied) return denied
  try {
    const report = await tracked('seller-verification', async admin => (await ruleEnabled('seller_confirmation')) ? runVerificationSweep(admin) : { skipped: 1 })
    return NextResponse.json(report, { headers: noStore })
  } catch { console.error('[seller-verification] unavailable'); return NextResponse.json({ error: 'unavailable' }, { status: 503, headers: noStore }) }
}
