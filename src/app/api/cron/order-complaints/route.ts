import { NextResponse } from 'next/server'
import { cronGate, noStore } from '@/lib/cron/auth'
import { tracked } from '@/lib/billing/scheduler'
import { ruleEnabled } from '@/lib/foundation/rules'
import { runComplaintSweep } from '@/lib/foundation/order-complaints'

export const dynamic = 'force-dynamic'
export const maxDuration = 30
// D51: 404 unless PRINTINGBG_ORDER_COMPLAINTS=true (and CRON_SECRET); does nothing while the legal_rules switch `order_complaints` is off. Marks the 48 h reminders and 72 h escalations
// (internal targets) and queues the notices into the legal outbox; e-mail sending stays the separate legal-mail worker. Idempotent: running twice changes nothing the second time.
export async function GET(request: Request) {
  const denied = cronGate(request, { enabled: process.env.PRINTINGBG_ORDER_COMPLAINTS === 'true' })
  if (denied) return denied
  try {
    const report = await tracked('order-complaints', async admin => (await ruleEnabled('order_complaints')) ? runComplaintSweep(admin) : { skipped: 1 })
    return NextResponse.json(report, { headers: noStore })
  } catch { console.error('[order-complaints] unavailable'); return NextResponse.json({ error: 'unavailable' }, { status: 503, headers: noStore }) }
}
