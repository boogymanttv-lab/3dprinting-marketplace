import { NextResponse } from 'next/server'
import { cronGate, noStore } from '@/lib/cron/auth'
import { tracked } from '@/lib/billing/scheduler'
import { billing } from '@/lib/stripe'
import { refreshAccount } from '@/lib/billing/connect'
import { shopStripeField } from '@/lib/billing/policy'

export const dynamic = 'force-dynamic'
export const maxDuration = 60
// U5/U6: re-reads connected accounts from Stripe (read-only towards Stripe) in small batches, oldest mirror first, so a missed webhook cannot leave a shop
// wrongly enabled or blocked. 404 unless PRINTINGBG_CONNECT_SYNC=true. Writes only the existing shop flags and the seller_profiles mirror.
export async function GET(request: Request) {
  const denied = cronGate(request, { enabled: process.env.PRINTINGBG_CONNECT_SYNC === 'true' })
  if (denied) return denied
  try {
    const report = await tracked('connect-sync', async admin => {
      const context = await billing()
      const col = shopStripeField(context.live, 'connect_account_id')
      const { data: shops } = await admin.from('shops').select(`id, ${col}`).not(col, 'is', null).limit(200)
      const ids = ((shops ?? []) as unknown as Record<string, string>[]).map(s => ({ id: s.id, account: s[col] }))
      const { data: sp } = await admin.from('seller_profiles').select('shop_id, stripe_synced_at').in('shop_id', ids.map(i => i.id))
      const at = new Map((sp ?? []).map(r => [r.shop_id as string, (r.stripe_synced_at as string | null) ?? '']))
      const batch = ids.sort((a, b) => (at.get(a.id) ?? '').localeCompare(at.get(b.id) ?? '')).slice(0, 10)
      let synced = 0, failed = 0
      for (const s of batch) { try { await refreshAccount(context, s.id, s.account); synced++ } catch { failed++ } }
      return { candidates: ids.length, synced, failed }
    })
    return NextResponse.json(report, { headers: noStore })
  } catch { console.error('[connect-sync] unavailable'); return NextResponse.json({ error: 'unavailable' }, { status: 503, headers: noStore }) }
}
