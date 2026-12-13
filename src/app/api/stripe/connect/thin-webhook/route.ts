import Stripe from 'stripe'
import { billingResponse, sandbox } from '@/lib/stripe'
import { sandboxSettings } from '@/lib/billing/policy'
import { handleConnectEvent, verifyConnectEvent } from '@/lib/billing/connect-events'

export async function POST(request: Request) {
  return billingResponse(async () => {
    const { key } = sandboxSettings(process.env)
    const notice = verifyConnectEvent(new Stripe(key), await request.text(),
      request.headers.get('stripe-signature') ?? '', process.env)
    await handleConnectEvent(await sandbox(), notice)
    return { received: true }
  })
}
