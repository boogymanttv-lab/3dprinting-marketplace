import { randomUUID } from 'node:crypto'
import { authenticated, billingResponse } from '@/lib/stripe'
import { checkout } from '@/lib/billing/checkout'
import { check, livePilotAllows } from '@/lib/billing/policy'
import { adsEnabled, adErrorResponse } from '@/lib/ads'
import { BillingError } from '@/lib/billing/policy'

export const dynamic = 'force-dynamic'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// Pay an APPROVED campaign through the existing Stripe Checkout architecture (kind 'ad_campaign', EUR, platform account). The amount is read from the database
// price snapshot, never from the request. Activation happens only in the verified webhook (apply_billing_event -> ad_campaign_mark_paid).
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return billingResponse(async () => {
    check(adsEnabled(), 404)
    const { id } = await params
    check(UUID.test(id), 400)
    const context = await authenticated()
    const { admin, user, stripe, live } = context
    const { data: shop } = await admin.from('shops').select('id, is_active').eq('owner_id', user.id).maybeSingle()
    check(shop?.is_active, 403, 'Нужен е активен магазин.')
    if (live) check(livePilotAllows(process.env, 'ADS', shop!.id), 403, 'Плащанията за реклама още не са отворени.')
    // reuse a still-open payment session of this campaign, otherwise close the stale one and start a new attempt
    const { data: prior } = await admin.from('billing_checkouts').select('id, session_id').eq('user_id', user.id).eq('kind', 'ad_campaign').eq('state', 'pending')
      .eq('payload->>campaign_id', id).order('created_at', { ascending: false }).limit(1).maybeSingle()
    if (prior?.session_id) {
      const old = await stripe.checkout.sessions.retrieve(prior.session_id)
      check(old.livemode === Boolean(live) && old.metadata?.printingbg_ref === prior.id, 409)
      if (old.status === 'open' && old.url) return { sessionId: old.id, url: old.url }
      check(old.status !== 'complete', 409, 'Плащането вече е получено. Провери състоянието на кампанията.')
      await admin.from('billing_checkouts').update({ state: 'expired' }).eq('id', prior.id).eq('state', 'pending').throwOnError()
    }
    const prepared = await admin.rpc('ad_campaign_checkout_prepare', { p_id: id, p_owner: user.id })
    if (prepared.error) { const m = adErrorResponse(prepared.error.message); throw new BillingError(m.status, m.error) }
    const row = (prepared.data as { amount_cents: number; title: string }[])[0]
    check(row && row.amount_cents >= 50, 409)
    return checkout(context, {
      kind: 'ad_campaign', attempt: randomUUID(), shop_id: shop!.id, amount: row.amount_cents,
      payload: { campaign_id: id, title: 'Реклама в 3DPrintingBG: ' + row.title.slice(0, 60) },
    })
  })
}
