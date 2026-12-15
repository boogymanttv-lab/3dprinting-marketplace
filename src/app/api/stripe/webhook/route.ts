import { legacyWebhook, legacySignatureOnly } from '@/lib/billing/legacy-webhook'
import { webhook } from '@/lib/billing/webhook'

export function POST(request: Request) {
  if (process.env.STRIPE_MODE === 'live') return legacySignatureOnly(request)
  if (process.env.STRIPE_MODE === 'legacy') return legacyWebhook(request)
  return webhook(request, false)
}
