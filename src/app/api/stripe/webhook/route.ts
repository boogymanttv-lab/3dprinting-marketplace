import { billingResponse } from '@/lib/stripe'
import { check } from '@/lib/billing/policy'
import { webhook } from '@/lib/billing/webhook'

// Live: the old platform URL is decommissioned (the Live destinations are /api/stripe/live/*). 410 makes Stripe stop retrying.
// Every other mode keeps the Sandbox platform handler.
export function POST(request: Request) {
  if (process.env.STRIPE_MODE === 'live') return billingResponse(async () => { check(false, 410, 'Endpoint деактивиран.') })
  return webhook(request, false)
}
