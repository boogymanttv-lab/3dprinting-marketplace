import { connectWebhook } from '@/lib/billing/connect-events'

export function POST(request: Request) {
  return connectWebhook(request, false)
}
