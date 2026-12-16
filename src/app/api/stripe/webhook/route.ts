import { billingResponse } from '@/lib/stripe'
import { check } from '@/lib/billing/policy'
import { after } from 'next/server'
import { webhook } from '@/lib/billing/webhook'
import { deliverNotifications } from '@/lib/billing/scheduler'

// Live: the old platform URL is decommissioned (the Live destinations are /api/stripe/live/*). 410 makes Stripe stop retrying.
// Every other mode keeps the Sandbox platform handler.
export async function POST(request: Request) {
  if (process.env.STRIPE_MODE === 'live') return billingResponse(async () => { check(false, 410, 'Endpoint деактивиран.') })
  const response = await webhook(request, false)
  // 005H: Sandbox notifications are "delivered" to a recording transport (no e-mail), after the response
  if (response.ok) after(() => deliverNotifications(5).catch(() => {}))
  return response
}
