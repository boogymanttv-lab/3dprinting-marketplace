import { NextResponse } from 'next/server'
import { cronGate, noStore } from '@/lib/cron/auth'
import { financialHealth } from '@/lib/billing/health'
import { tracked } from '@/lib/billing/scheduler'

export const dynamic = 'force-dynamic'
export const maxDuration = 30

// Daily, read-only: counts and ages only. Off (404) unless PRINTINGBG_FINANCIAL_HEALTH=true. One summary line goes to the Vercel logs
// (warn for warning, error for critical); no address, name, amount or payload is ever logged. Nothing is corrected automatically.
export async function GET(request: Request) {
  const denied = cronGate(request, { enabled: process.env.PRINTINGBG_FINANCIAL_HEALTH === 'true' })
  if (denied) return denied
  try {
    const report = await tracked('health', async admin => ({ ...(await financialHealth(admin)) }))
    const line = `[financial-health] ${report.status} ${report.issues.map(i => i.code).join(',') || 'ok'}`
    if (report.status === 'critical') console.error(line); else if (report.status !== 'healthy') console.warn(line); else console.info(line)
    return NextResponse.json(report, { headers: noStore })
  } catch {
    console.error('[financial-health] unavailable')
    return NextResponse.json({ status: 'unavailable', issues: [], counts: {} }, { status: 503, headers: noStore })
  }
}
