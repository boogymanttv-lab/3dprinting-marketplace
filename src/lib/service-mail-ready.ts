// Service mail requires the existing authenticated scheduler and provider. Every send
// reserves the shared database budget even when the general budget flag is off.
export function serviceMailReady(env: NodeJS.ProcessEnv = process.env) {
  return env.VERCEL_ENV === 'production' && env.STRIPE_MODE === 'live' &&
    Boolean(env.RESEND_API_KEY) && (env.CRON_SECRET?.length ?? 0) >= 32
}
