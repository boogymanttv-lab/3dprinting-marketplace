import { billingResponse } from '@/lib/stripe'
import { subscriptionOverview } from '@/lib/billing/overview'

export const dynamic = 'force-dynamic'

// Mission 005H: the seller's own subscription overview (current plan, status, next payment, slots, pending and scheduled changes, invoices).
export function GET() {
  return billingResponse(subscriptionOverview)
}
