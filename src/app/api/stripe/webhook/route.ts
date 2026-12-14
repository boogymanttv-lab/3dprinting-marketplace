import { productionBilling } from '@/lib/billing/legacy'
import { legacyWebhook } from '@/lib/billing/legacy-webhook'
import { webhook } from '@/lib/billing/webhook'

export function POST(request: Request) {
  return productionBilling() ? legacyWebhook(request) : webhook(request, false)
}
