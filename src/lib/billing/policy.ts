import type Stripe from 'stripe'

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

export function accountReady(account: Stripe.Account) {
  const controller = account.controller
  const requirements = account.requirements
  return controller?.stripe_dashboard?.type === 'full' && controller.fees?.payer === 'account' &&
    controller.losses?.payments === 'stripe' && controller.requirement_collection === 'stripe' &&
    account.details_submitted && account.charges_enabled && account.payouts_enabled &&
    account.capabilities?.card_payments === 'active' && account.capabilities.transfers === 'active' &&
    !!requirements && !requirements.disabled_reason && !requirements.currently_due?.length &&
    !requirements.past_due?.length && !requirements.pending_verification?.length && !requirements.errors?.length
}

export function priceMatches(price: Stripe.Price, id: string, amount: number) {
  return price.id === id && !price.livemode && price.active && price.currency === 'eur' &&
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
  check(env.VERCEL_ENV !== 'production' && env.STRIPE_MODE === 'sandbox' &&
    key && /^sk_test_[a-zA-Z0-9]+$/.test(key) && platform && /^acct_[a-zA-Z0-9]+$/.test(platform) &&
    base && /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(base) &&
    /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(env.NEXT_PUBLIC_SUPABASE_URL ?? ''),
  503, 'Необходима е изолирана Sandbox конфигурация.')
  return { key, platform, base }
}
