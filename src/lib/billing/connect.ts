import type Stripe from 'stripe'
import type { BillingContext } from '../stripe'
import { accountReady, check } from './policy'

export async function refreshAccount({ stripe, admin }: BillingContext, shopId: string, accountId: string) {
  const account = await stripe.accounts.retrieve(accountId)
  check(account.id === accountId && account.metadata?.printingbg_shop === shopId, 403)
  const ready = accountReady(account)
  await admin.from('shops').update({
    stripe_connect_onboarded: account.details_submitted,
    stripe_connect_charges_enabled: ready,
    stripe_connect_payouts_enabled: account.payouts_enabled,
  }).eq('id', shopId).eq('stripe_connect_account_id', accountId).select('id').single().throwOnError()
  return ready
}

export function accountParams(shopId: string): Stripe.AccountCreateParams {
  return {
    country: 'BG',
    controller: {
      stripe_dashboard: { type: 'full' },
      requirement_collection: 'stripe',
      fees: { payer: 'account' },
      losses: { payments: 'stripe' },
    },
    capabilities: { card_payments: { requested: true }, transfers: { requested: true } },
    metadata: { printingbg_shop: shopId },
  }
}
