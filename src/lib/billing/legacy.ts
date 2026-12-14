import Stripe from 'stripe'
import { createAdminClient } from '../supabase/admin'
import { check } from './policy'
import { legacySettings } from './legacy-settings'


export async function legacy() {
  const { account, key, base } = legacySettings(process.env)
  const stripe = new Stripe(key, { maxNetworkRetries: 2 })
  const [identity, balance] = await Promise.all([stripe.accounts.retrieveCurrent(), stripe.balance.retrieve()])
  check(identity.id === account && balance.livemode === true, 503)
  return { stripe, admin: createAdminClient(), base, account }
}

export function productionBilling() {
  return process.env.STRIPE_MODE === 'legacy' || process.env.STRIPE_MODE === 'live'
}

export function verifyLegacyEvent(raw: string, signature: string, env: NodeJS.ProcessEnv) {
  legacySettings(env)
  const secret = env.STRIPE_WEBHOOK_SECRET
  const otherSecrets = ['LIVE_WEBHOOK_SECRET', 'LIVE_CONNECT_WEBHOOK_SECRET', 'LIVE_THIN_WEBHOOK_SECRET',
    'SANDBOX_WEBHOOK_SECRET', 'SANDBOX_CONNECT_WEBHOOK_SECRET', 'SANDBOX_THIN_WEBHOOK_SECRET']
  check(secret?.startsWith('whsec_') && otherSecrets.every(name => env['PRINTINGBG_' + name] !== secret), 503)
  let event: Stripe.Event
  try {
    event = Stripe.webhooks.constructEvent(raw, signature, secret!)
  } catch {
    check(false, 400, 'Невалиден подпис.')
  }
  check(event.livemode === true)
  // Legacy Destination Charges and Billing use platform events. Historical Connect
  // account.updated deliveries may carry the connected account in the envelope.
  check(!event.account || event.type === 'account.updated')
  return event
}
