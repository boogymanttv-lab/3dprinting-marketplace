import { productionBilling } from '@/lib/billing/legacy'
import { legacyTopup } from '@/lib/billing/legacy-actions'
import { authenticated, billingResponse } from '@/lib/stripe'
import { checkout } from '@/lib/billing/checkout'
import { cents, check } from '@/lib/billing/policy'
import { TOPUP_PACKAGES } from '@/lib/credits'

export async function POST(request: Request) {
  return billingResponse(async () => {
    if (productionBilling()) return legacyTopup(await request.json().catch(() => null))
    const context = await authenticated()
    check(!context.live, 503)
    const body = await request.json().catch(() => null)
    const pkg = TOPUP_PACKAGES.find(p => p.id === body?.packageId)
    check(pkg)
    const { data } = await context.admin.from('shops').select('id')
      .eq('owner_id', context.user.id).maybeSingle().throwOnError()
    check(data, 403)
    return checkout(context, {
      kind: 'credits_topup', attempt: body.attempt, shop_id: data.id, amount: cents(pkg.eur),
      payload: { credits: pkg.credits + pkg.bonus, bonus: pkg.bonus, package_id: pkg.id },
    })
  })
}
