import { NextResponse } from 'next/server'
import { cronGate, noStore } from '@/lib/cron/auth'
import { tracked } from '@/lib/billing/scheduler'
import { drainLegalMail } from '@/lib/foundation/legal-mail'

export const dynamic = 'force-dynamic'
export const maxDuration = 30
// 404 unless PRINTINGBG_LEGAL_MAIL=true; does nothing until the legal_rules switch `legal_mail` is on.
export async function GET(request: Request) {
  const denied = cronGate(request, { enabled: process.env.PRINTINGBG_LEGAL_MAIL === 'true' })
  if (denied) return denied
  try {
    const report = await tracked('legal-mail', async admin => {
      const { data } = await admin.from('legal_rules').select('enabled').eq('key', 'legal_mail').maybeSingle()
      const { data: seller } = await admin.from('legal_rules').select('enabled').eq('key', 'seller_confirmation').maybeSingle()
      const sellerOnly = data?.enabled !== true && seller?.enabled === true && process.env.PRINTINGBG_SELLER_VERIFICATION === 'true'
      if (data?.enabled !== true && !sellerOnly) return { skipped: 1 }
      return drainLegalMail(admin, { sellerOnly, ...(process.env.STRIPE_MODE === 'sandbox' ? { testTransport: async (_m: unknown, key: string) => 'sandbox-' + key } : {}) })
    })
    return NextResponse.json(report, { headers: noStore })
  } catch { console.error('[legal-mail] unavailable'); return NextResponse.json({ error: 'unavailable' }, { status: 503, headers: noStore }) }
}
