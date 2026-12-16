import { NextResponse } from 'next/server'
import { cronGate, noStore } from '@/lib/cron/auth'
import { tracked } from '@/lib/billing/scheduler'
import { drainInvoiceEmails, runInvoicing } from '@/lib/billing/invoicing'
import { reconcileLedger } from '@/lib/billing/reconcile'
import { billing } from '@/lib/stripe'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

// Daily; 404 unless PRINTINGBG_COMMISSION_INVOICING=true. Even then it does nothing until the legal_rules switch `commission_invoicing`,
// a configured issuer and an enabled tax regime exist (D32). A month's entries are claimed once, so a repeat run finds nothing.
export async function GET(request: Request) {
  const denied = cronGate(request, { enabled: process.env.PRINTINGBG_COMMISSION_INVOICING === 'true' })
  if (denied) return denied
  try {
    const sandbox = process.env.STRIPE_MODE === 'sandbox'
    const report = await tracked('commission-invoices', async admin => {
      // 1) recover missed financial events (webhook gaps), 2) invoice. Each step is idempotent and switched on its own.
      const reconcile = await reconcileLedger(admin, (await billing()).stripe)
      const invoicing = await runInvoicing(admin)
      const emails = invoicing.skipped ? { skipped: 1 } : await drainInvoiceEmails(admin, sandbox ? { testTransport: async () => {} } : {})
      return { ...invoicing, emails, reconcile }
    })
    return NextResponse.json(report, { headers: noStore })
  } catch {
    console.error('[commission-invoices] unavailable')
    return NextResponse.json({ error: 'unavailable' }, { status: 503, headers: noStore })
  }
}
