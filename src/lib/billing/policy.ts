import type Stripe from 'stripe'
import { PRODUCTION_SUPABASE_REF, sandboxDatabase, validHostedKeys } from './sandbox-db'

export class BillingError extends Error {
  constructor(public status: number, message: string) {
    super(message)
  }
}

export function check(value: unknown, status = 400, message = 'Невалидни платежни данни.'): asserts value {
  if (!value) throw new BillingError(status, message)
}

export function cents(price: unknown) {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(String(price))
  check(match)
  const amount = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'))
  check(Number.isSafeInteger(amount) && amount > 0 && amount <= 99_999_999)
  return amount
}

export function orderAmounts(price: unknown, quantity: unknown, stock: number, bps: number) {
  check(typeof quantity === 'number' && Number.isSafeInteger(quantity) && quantity > 0 &&
    Number.isInteger(stock) && quantity <= stock, 400, 'Невалидно количество.')
  check(Number.isInteger(bps) && bps >= 0 && bps <= 10000, 503)
  const unit = cents(price)
  const amount = unit * quantity
  check(amount >= 50 && amount <= 99_999_999)
  return { unit, quantity, amount, fee: Math.floor((amount * bps + 5000) / 10000) }
}

export function priceMatches(price: Stripe.Price, id: string, amount: number, live = false) {
  return price.id === id && price.livemode === live && price.active && price.currency === 'eur' &&
    price.unit_amount === amount && price.billing_scheme === 'per_unit' &&
    price.recurring?.interval === 'month' && price.recurring.interval_count === 1 &&
    price.recurring.usage_type === 'licensed' && !price.transform_quantity
}

export function objectId(value: string | { id: string } | null | undefined) {
  return typeof value === 'string' ? value : value?.id
}

export function sandboxSettings(env: NodeJS.ProcessEnv) {
  const key = env.PRINTINGBG_STRIPE_SANDBOX_KEY
  const platform = env.PRINTINGBG_STRIPE_SANDBOX_ACCOUNT
  const base = env.NEXT_PUBLIC_APP_URL
  const database = sandboxDatabase(env)
  check(database &&
    key && /^sk_test_[a-zA-Z0-9]+$/.test(key) && platform && /^acct_[a-zA-Z0-9]+$/.test(platform) &&
    base && /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(base),
  503, 'Необходима е изолирана Sandbox конфигурация.')
  return { key, platform, base, database }
}

const productionRef = PRODUCTION_SUPABASE_REF
const productionBase = 'https://www.3dprintingbg.com'

export const liveSnapshotVersion = '2026-11-18.endive'

export function stripeEnv(env: NodeJS.ProcessEnv, name: string) {
  return env['PRINTINGBG_' + (env.STRIPE_MODE === 'live' ? 'LIVE_' : 'SANDBOX_') + name]
}

export function liveSettings(env: NodeJS.ProcessEnv) {
  const key = env.PRINTINGBG_STRIPE_LIVE_KEY
  const platform = env.PRINTINGBG_STRIPE_LIVE_ACCOUNT
  const allowedKeys = validHostedKeys(productionRef, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, env.SUPABASE_SERVICE_ROLE_KEY)
  check(env.STRIPE_MODE === 'live' && env.VERCEL_ENV === 'production' &&
    allowedKeys && env.NEXT_PUBLIC_APP_URL === productionBase &&
    env.NEXT_PUBLIC_SUPABASE_URL === 'https://' + productionRef + '.supabase.co' &&
    key && /^rk_live_[a-zA-Z0-9]+$/.test(key) && key !== env.PRINTINGBG_STRIPE_LIVE_READONLY_KEY &&
    platform && /^acct_[a-zA-Z0-9]+$/.test(platform) &&
    platform !== env.PRINTINGBG_STRIPE_SANDBOX_ACCOUNT &&
    platform !== 'acct_1UhCsLPRwYpkvvAO',
    503, 'Необходима е потвърдена Live конфигурация.')
  return { key, platform, base: productionBase, ref: productionRef }
}

export function livePilotAllows(env: NodeJS.ProcessEnv, capability: 'CONNECT' | 'CARD' | 'SUBSCRIPTIONS' | 'ADS', shopId: string) {
  return env.STRIPE_MODE === 'live' && env['PRINTINGBG_ENABLE_LIVE_' + capability] === 'true' &&
    /^[a-f0-9-]{36}$/i.test(shopId) && (env.PRINTINGBG_LIVE_PILOT_SHOPS ?? '').split(',').map(id => id.trim()).includes(shopId)
}

// Public access requires a separate explicit opt-in after the pilot. Existing live flags still gate every capability.
export function liveShopAllows(env: NodeJS.ProcessEnv, capability: 'CONNECT' | 'CARD' | 'SUBSCRIPTIONS' | 'ADS', shopId: string) {
  return livePilotAllows(env, capability, shopId) ||
    (env.STRIPE_MODE === 'live' && env['PRINTINGBG_ENABLE_LIVE_' + capability] === 'true' &&
      env['PRINTINGBG_ENABLE_PUBLIC_' + capability] === 'true' && /^[a-f0-9-]{36}$/i.test(shopId))
}

// A new seller has no shop ID and must never inherit pilot access.
export function subscriptionAccess(env: NodeJS.ProcessEnv, shopId?: string | null) {
  if (env.STRIPE_MODE === 'sandbox') return true
  if (shopId) return liveShopAllows(env, 'SUBSCRIPTIONS', shopId)
  return env.STRIPE_MODE === 'live' && env.PRINTINGBG_ENABLE_LIVE_SUBSCRIPTIONS === 'true'
    && env.PRINTINGBG_ENABLE_PUBLIC_SUBSCRIPTIONS === 'true'
}

export function shopStripeField(live: boolean | undefined, field: string) {
  return (live ? 'stripe_live_' : 'stripe_') + field
}
