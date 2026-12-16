import { authenticated, billingResponse } from '@/lib/stripe'
import { check } from '@/lib/billing/policy'
import { cancelDowngrade, changeStatus, confirmChange, currentSubscription, openInvoiceUrl, previewChange, refreshFromStripe,
  setCancelAtPeriodEnd } from '@/lib/billing/lifecycle'

// Mission 005H: the seller's subscription actions (own subscription only; see src/lib/billing/lifecycle.ts).
//   preview {plan, attempt}  -> Stripe-calculated quote, stored as a plan change
//   confirm {changeId}       -> upgrade now (paid proration) or downgrade at the end of the paid period
//   status  {changeId}       -> state of a change (after a 3D Secure / hosted invoice page)
//   downgrade-cancel, cancel, resume, pay (hosted page of the open invoice), refresh (re-read Stripe), keep {listingIds}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function POST(request: Request, { params }: { params: Promise<{ action: string }> }) {
  const { action } = await params
  return billingResponse(async () => {
    const ctx = await authenticated()
    const body = await request.json().catch(() => ({})) ?? {}
    switch (action) {
      case 'preview': return previewChange(ctx, body.plan, body.attempt)
      case 'confirm': return confirmChange(ctx, body.changeId)
      case 'status': check(typeof body.changeId === 'string' && UUID.test(body.changeId)); return changeStatus(ctx, body.changeId)
      case 'downgrade-cancel': return cancelDowngrade(ctx)
      case 'cancel': return setCancelAtPeriodEnd(ctx, true)
      case 'resume': return setCancelAtPeriodEnd(ctx, false)
      case 'pay': return openInvoiceUrl(ctx)
      case 'refresh': return refreshFromStripe(ctx)
      case 'keep': {
        const ids = Array.isArray(body.listingIds) ? body.listingIds : null
        check(ids && ids.length <= 1000 && ids.every((v: unknown) => typeof v === 'string' && UUID.test(v)))
        const s = await currentSubscription(ctx)
        check(s?.scheduled_plan_id, 409, 'Няма насрочена смяна на плана.')
        const { error } = await ctx.admin.rpc('billing_keep_choose', { p_user: ctx.user.id, p_listings: ids })
        check(!error, error?.code === 'P0001' ? 400 : 503, error?.code === 'P0001' ? error.message : undefined)
        return { ok: true, kept: ids.length }
      }
    }
    check(false, 404)
    return {}
  })
}
