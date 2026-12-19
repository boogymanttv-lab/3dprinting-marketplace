import type Stripe from 'stripe'
import type { BillingContext } from '../stripe'
import { check, shopStripeField } from './policy'
import { syncPublicListings } from '../cache-sync'
import type { ConnectState } from './connect-status'

export const connectApi = { apiVersion: '2026-11-18.endive' } as const
const accountIncludes: Stripe.V2.Core.AccountRetrieveParams['include'] = [
  'configuration.merchant', 'defaults', 'requirements', 'identity',
]

export function accountParams(shopId: string, email: string, entityType?: 'individual' | 'company'): Stripe.V2.Core.AccountCreateParams {
  return {
    contact_email: email,
    identity: entityType ? { country: 'BG', entity_type: entityType } : { country: 'BG' },
    dashboard: 'full',
    defaults: { responsibilities: { fees_collector: 'stripe', losses_collector: 'stripe' } },
    configuration: { merchant: { capabilities: { card_payments: { requested: true } } } },
    metadata: { printingbg_shop: shopId },
  }
}

export function sellerReadiness(account: Stripe.V2.Core.Account, live = false) {
  const responsibilities = account.defaults?.responsibilities
  const merchant = account.configuration?.merchant
  const compatible = account.livemode === Boolean(live) && account.closed === false && account.identity?.country === 'BG' &&
    account.dashboard === 'full' && merchant?.applied === true &&
    responsibilities?.fees_collector === 'stripe' && responsibilities.losses_collector === 'stripe' &&
    responsibilities.requirements_collector === 'stripe'
  const deadline = account.requirements?.summary?.minimum_deadline?.status
  const noBlockingRequirements = (!deadline || deadline === 'eventually_due') &&
    Array.isArray(account.requirements?.entries) &&
    account.requirements.entries.every(entry => entry.minimum_deadline?.status === 'eventually_due' && !entry.errors.length)
  const payouts = compatible && merchant?.capabilities?.stripe_balance?.payouts?.status === 'active'
  const ready = payouts && noBlockingRequirements && merchant?.capabilities?.card_payments?.status === 'active'
  return { compatible, ready, payouts }
}

// The seller-facing state derived from the real Stripe account (also mirrored for review and card eligibility).
export function accountState(account: Stripe.V2.Core.Account, live: boolean): ConnectState {
  const { compatible, ready } = sellerReadiness(account, live)
  if (account.closed === true) return 'closed' as ConnectState
  if (!compatible) return 'config_error'
  if (ready) return 'enabled'
  const entries = Array.isArray(account.requirements?.entries) ? account.requirements.entries : []
  const status = account.requirements?.summary?.minimum_deadline?.status
  if (status === 'past_due' || entries.some(entry => entry.errors?.length || entry.minimum_deadline?.status === 'past_due')) return 'info_required'
  if (status === 'currently_due' || entries.some(entry => entry.minimum_deadline?.status === 'currently_due')) return 'onboarding_incomplete'
  return 'verification_pending'
}

export async function refreshAccount(
  { stripe, admin, live }: BillingContext, shopId: string, accountId: string, options?: { requireFullDashboard: boolean },
) {
  const account = await stripe.v2.core.accounts.retrieve(accountId, { include: accountIncludes }, connectApi)
  check(account.livemode === Boolean(live) && account.id === accountId && account.metadata?.printingbg_shop === shopId, 403)
  const { ready, payouts, compatible } = sellerReadiness(account, live)
  await admin.from('shops').update({
    [shopStripeField(live, 'connect_onboarded')]: ready,
    [shopStripeField(live, 'connect_charges_enabled')]: ready,
    [shopStripeField(live, 'connect_payouts_enabled')]: payouts,
  }).eq('id', shopId).eq(shopStripeField(live, 'connect_account_id'), accountId).select('id').single().throwOnError()
  // U5: mirror what Stripe reports next to the declared seller type. Never blocks the refresh; never changes the declared type or status.
  try {
    await admin.rpc('seller_stripe_sync', { p_shop: shopId, p_state: accountState(account, live), p_entity: account.identity?.entity_type ?? null })
  } catch { console.error('[connect] mirror failed') }
  syncPublicListings() // card payment availability is shown on the shop's public listings
  if (options?.requireFullDashboard) {
    check(compatible, 409, 'Stripe акаунтът не отговаря на настройките за Full Dashboard.')
  }
  return ready
}

export async function refreshMappedAccount(context: BillingContext, accountId: string) {
  const { data } = await context.admin.from('shops').select('id')
    .eq(shopStripeField(context.live, 'connect_account_id'), accountId).maybeSingle().throwOnError()
  if (data) await refreshAccount(context, data.id, accountId)
}

export async function createSeller(stripe: Stripe, shopId: string, email: string, live = false, entityType?: 'individual' | 'company') {
  const account = await stripe.v2.core.accounts.create(accountParams(shopId, email, entityType), {
    ...connectApi, idempotencyKey: 'printingbg-onboard-v2-' + shopId,
  })
  check(account.livemode === Boolean(live) && account.metadata?.printingbg_shop === shopId, 503)
  return account.id
}

export async function createOnboardingLink(stripe: Stripe, accountId: string, base: string, live = false, setup = false) {
  // The installed SDK types require configurations. Endive derives them from the account.
  const link: Stripe.V2.Core.AccountLink = await stripe.rawRequest('POST', '/v2/core/account_links', {
    account: accountId,
    use_case: {
      type: 'account_onboarding',
      account_onboarding: {
        refresh_url: base + '/api/stripe/connect/onboard' + (setup ? '?setup=1' : ''),
        return_url: base + (setup ? '/dashboard/setup?connect_return=1' : '/dashboard/settings?connect_return=1'),
      },
    },
  }, connectApi)
  check(link.livemode === live && link.account === accountId && /^https:\/\/connect\.stripe\.com\//.test(link.url), 503)
  return link.url
}
