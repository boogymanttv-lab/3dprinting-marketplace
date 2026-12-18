/** A separate owner opt-in and public live purchases are required before applying transition limits.
 * @param {NodeJS.ProcessEnv} env */
export function planReleaseEnabled(env) {
  return env.STRIPE_MODE === 'live' && env.PRINTINGBG_BILLING_LIFECYCLE === 'true' &&
    env.PRINTINGBG_PLAN_TRANSITION === 'true' && env.PRINTINGBG_PLAN_ENFORCEMENT_READY === 'true' &&
    env.PRINTINGBG_ENABLE_LIVE_SUBSCRIPTIONS === 'true' && env.PRINTINGBG_ENABLE_PUBLIC_SUBSCRIPTIONS === 'true'
}
