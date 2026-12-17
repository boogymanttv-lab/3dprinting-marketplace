import { NextResponse } from 'next/server'
import { cronGate, noStore } from '@/lib/cron/auth'
import { tracked } from '@/lib/billing/scheduler'
import { drainDirectQueue } from '@/lib/email-budget'
import { sendQueuedMail } from '@/lib/email'

export const dynamic = 'force-dynamic'
export const maxDuration = 30
// D58: 404 unless PRINTINGBG_EMAIL_BUDGET=on. Sends the important direct mails (order confirmation, status, plan change) that waited for the shared e-mail budget. Sandbox uses a recording transport.
export async function GET(request: Request) {
  const denied = cronGate(request, { enabled: process.env.PRINTINGBG_EMAIL_BUDGET === 'on' })
  if (denied) return denied
  try {
    const report = await tracked('email-queue', async admin => { const rec = await admin.rpc('email_budget_reconcile').then(r => r.data ?? null, () => null); return { reconcile: rec, ...await drainDirectQueue(admin, process.env.STRIPE_MODE === 'sandbox' ? async () => null : sendQueuedMail) } })
    return NextResponse.json(report, { headers: noStore })
  } catch { console.error('[email-queue] unavailable'); return NextResponse.json({ error: 'unavailable' }, { status: 503, headers: noStore }) }
}
