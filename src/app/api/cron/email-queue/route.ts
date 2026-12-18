import { NextResponse } from 'next/server'
import { cronGate, noStore } from '@/lib/cron/auth'
import { tracked } from '@/lib/billing/scheduler'
import { budgetEnabled, drainDirectQueue } from '@/lib/email-budget'
import { sendQueuedMail } from '@/lib/email'
import { serviceMailReady } from '@/lib/service-mail-ready'

export const dynamic = 'force-dynamic'
export const maxDuration = 30

// The existing scheduler also drains explicitly queued service notices. With the
// general budget flag off, only that source is claimable and budget reservation
// remains mandatory. Marketing and other queues are unaffected.
export async function GET(request: Request) {
  const general = budgetEnabled()
  const denied = cronGate(request, { enabled: general || serviceMailReady() })
  if (denied) return denied
  try {
    const report = await tracked('email-queue', async admin => {
      if (!general) return drainDirectQueue(admin, sendQueuedMail, { serviceOnly: true })
      const rec = await admin.rpc('email_budget_reconcile').then(r => r.data ?? null, () => null)
      return { reconcile: rec, ...await drainDirectQueue(admin, process.env.STRIPE_MODE === 'sandbox' ? async () => null : sendQueuedMail) }
    })
    return NextResponse.json(report, { headers: noStore })
  } catch {
    console.error('[email-queue] unavailable')
    return NextResponse.json({ error: 'unavailable' }, { status: 503, headers: noStore })
  }
}
