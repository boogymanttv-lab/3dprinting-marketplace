import Stripe from 'stripe'
import { connectApi, refreshMappedAccount } from './connect'
import { BillingError, check, liveSettings, sandboxSettings, stripeEnv } from './policy'
import { billing, billingResponse, type BillingContext } from '../stripe'

const accountEvents = new Set([
  'v2.core.account.updated',
  'v2.core.account.closed',
  'v2.core.account[requirements].updated',
  'v2.core.account[configuration.merchant].updated',
  'v2.core.account[configuration.merchant].capability_status_updated',
  'v2.core.account[defaults].updated',
  'v2.core.account[identity].updated',
  'v2.core.account_link.returned',
])

export function verifyConnectEvent(stripe: Stripe, body: string, signature: string, env: NodeJS.ProcessEnv) {
  const secret = stripeEnv(env, 'THIN_WEBHOOK_SECRET')
  check(secret?.startsWith('whsec_') && secret !== stripeEnv(env, 'WEBHOOK_SECRET') &&
    secret !== stripeEnv(env, 'CONNECT_WEBHOOK_SECRET'), 503)
  if (env.STRIPE_MODE === 'live') {
    check(![env.STRIPE_WEBHOOK_SECRET, env.PRINTINGBG_SANDBOX_WEBHOOK_SECRET,
      env.PRINTINGBG_SANDBOX_CONNECT_WEBHOOK_SECRET, env.PRINTINGBG_SANDBOX_THIN_WEBHOOK_SECRET].includes(secret), 503)
  }
  let notification
  try {
    notification = stripe.parseEventNotification(body, signature, secret!)
  } catch {
    throw new BillingError(400, 'Невалиден подпис или формат на Stripe събитието.')
  }
  check(notification?.object === 'v2.core.event' && notification.livemode === (env.STRIPE_MODE === 'live'))
  return notification
}

export async function handleConnectEvent(context: BillingContext, notice: Stripe.V2.Core.EventNotification) {
  if (!accountEvents.has(notice.type)) return
  check(/^[A-Za-z0-9_]+$/.test(notice.id), 400)
  const event = await context.stripe.v2.core.events.retrieve(notice.id, {}, connectApi)
  check(event.id === notice.id && event.livemode === Boolean(context.live) && event.type === notice.type)
  let accountId: string
  if (event.type === 'v2.core.account_link.returned' && notice.type === event.type) {
    accountId = event.data.account_id
  } else {
    check('related_object' in notice && 'related_object' in event &&
      notice.related_object?.type === 'v2.core.account' && event.related_object?.type === 'v2.core.account' &&
      notice.related_object.id === event.related_object.id)
    accountId = event.related_object.id
  }
  check(/^acct_[A-Za-z0-9]+$/.test(accountId))
  // Deliveries can be repeated or out of order. Always read current account state.
  await refreshMappedAccount(context, accountId)
}

export function connectWebhook(request: Request, live: boolean) {
  return billingResponse(async () => {
    check(process.env.STRIPE_MODE === (live ? 'live' : 'sandbox'), 404)
    const { key } = (live ? liveSettings : sandboxSettings)(process.env)
    const notice = verifyConnectEvent(new Stripe(key), await request.text(),
      request.headers.get('stripe-signature') ?? '', process.env)
    await handleConnectEvent(await billing(), notice)
    return { received: true }
  })
}
