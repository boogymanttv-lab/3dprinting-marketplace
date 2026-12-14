import { check } from './policy'
import { PRODUCTION_SUPABASE_REF, validHostedKeys } from './sandbox-db'

export function legacySettings(env: NodeJS.ProcessEnv) {
  const account = env.PRINTINGBG_LEGACY_STRIPE_ACCOUNT
  const key = env.STRIPE_SECRET_KEY
  const base = 'https://www.3dprintingbg.com'
  check((env.STRIPE_MODE === 'legacy' || env.STRIPE_MODE === 'live') && env.VERCEL_ENV === 'production' &&
    env.NEXT_PUBLIC_SUPABASE_URL === 'https://' + PRODUCTION_SUPABASE_REF + '.supabase.co' &&
    validHostedKeys(PRODUCTION_SUPABASE_REF, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, env.SUPABASE_SERVICE_ROLE_KEY) &&
    account && /^acct_[A-Za-z0-9]+$/.test(account) && account !== env.PRINTINGBG_STRIPE_LIVE_ACCOUNT &&
    account !== env.PRINTINGBG_STRIPE_SANDBOX_ACCOUNT && account !== 'acct_1UhCsLPRwYpkvvAO' &&
    key && /^(sk|rk)_live_[A-Za-z0-9]+$/.test(key) && key !== env.PRINTINGBG_STRIPE_LIVE_KEY,
    503, 'Липсва потвърдена конфигурация на стария Stripe акаунт.')
  return { account, key, base }
}
