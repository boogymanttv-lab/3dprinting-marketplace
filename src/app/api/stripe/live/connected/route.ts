import { webhook } from '@/lib/billing/webhook'

export function POST(request: Request) {
  return webhook(request, true, true)
}
