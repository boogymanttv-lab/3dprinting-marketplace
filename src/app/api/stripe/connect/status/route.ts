import { billing, billingDb, billingResponse } from '@/lib/stripe'
import { createClient } from '@/lib/supabase/server'
import { check, BillingError } from '@/lib/billing/policy'
import { accountState, canStartOnboarding, connectAvailability, connectMessages, type ConnectState } from '@/lib/billing/connect-status'
import { connectApi } from '@/lib/billing/connect'

// Read-only seller state for the settings panel. While the feature is off or the shop is outside the pilot no Stripe request is made.
export async function GET() {
  return billingResponse(async () => {
    const db = await createClient()
    const { data: { user } } = await db.auth.getUser()
    check(user, 401, 'Необходим е вход.')
    const { admin, live } = await billingDb()
    // only the columns of the active mode exist in every database (Sandbox has no stripe_live_* columns)
    const p = live ? 'stripe_live_connect_' : 'stripe_connect_'
    const { data: row } = await admin.from('shops')
      .select(`id,${p}account_id,${p}charges_enabled,${p}payouts_enabled`)
      .eq('owner_id', user.id).eq('is_active', true).maybeSingle().throwOnError()
    const record = row as unknown as Record<string, string | boolean | null> | null
    const shop = record && {
      id: record.id as string,
      account: record[p + 'account_id'] as string | null,
      ready: Boolean(record[p + 'charges_enabled']),
      payouts: Boolean(record[p + 'payouts_enabled']),
    }
    if (!shop) return answer('disabled', false)
    const availability = connectAvailability(process.env, shop.id)
    if (availability !== 'open') return answer(availability, false)
    if (!shop.account) return answer('not_connected', false)
    if (shop.ready && shop.payouts) return answer('enabled', true) // already confirmed by the Stripe webhook; no extra request
    try {
      const context = await billing()
      const account = await context.stripe.v2.core.accounts.retrieve(shop.account,
        { include: ['configuration.merchant', 'defaults', 'requirements', 'identity'] }, connectApi)
      check(account.livemode === live && account.id === shop.account && account.metadata?.printingbg_shop === shop.id, 403)
      return answer(accountState(account, live), true)
    } catch (error) {
      if (error instanceof BillingError && error.status < 500) throw error
      return answer('config_error', true)
    }
  })
}

function answer(state: ConnectState, hasAccount: boolean) {
  return { state, message: connectMessages[state], hasAccount, canStart: canStartOnboarding(state), canOpenDashboard: hasAccount && state !== 'disabled' && state !== 'pilot_restricted' }
}

export const dynamic = 'force-dynamic'
