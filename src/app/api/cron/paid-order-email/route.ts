import { NextResponse } from 'next/server'
import { cronGate, noStore } from '@/lib/cron/auth'
import { billingDb } from '@/lib/stripe'
import { drainPaidEmails } from '@/lib/billing/paid-email-outbox'
import { tracked } from '@/lib/billing/scheduler'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

// Every 5 minutes. Off (404) unless STRIPE_MODE=live, PRINTINGBG_ENABLE_PAID_EMAIL=true and RESEND_API_KEY are all set. No Stripe request is made:
// only the database and the e-mail provider are used (the outbox claims with a lease, retries with back-off, dead-letters after 6 tries / 22 h).
export async function GET(request: Request) {
  const enabled = process.env.STRIPE_MODE === 'live' && process.env.PRINTINGBG_ENABLE_PAID_EMAIL === 'true' && Boolean(process.env.RESEND_API_KEY)
  const denied = cronGate(request, { enabled })
  if (denied) return denied
  try {
    await billingDb()
    const result = await tracked('paid-email', admin => drainPaidEmails(admin, { limit: 10 }))
    return NextResponse.json(result, { headers: noStore })
  } catch (error) {
    console.error('[cron/paid-order-email]', error instanceof Error ? error.message.slice(0, 150) : 'failed')
    return NextResponse.json({ error: 'Task failed.' }, { status: 500, headers: noStore })
  }
}
