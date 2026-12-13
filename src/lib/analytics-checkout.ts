import { hasAnalyticsConsent, listingAnalyticsItem, PENDING_CHECKOUT, REPORTED_CHECKOUTS, trackAnalytics, type BeginCheckout } from './analytics'

export type ConfirmedCheckout = {
  conversionId: string
} & (
  | { kind: 'order'; itemId: string; quantity: number; unitPrice: number; value: number; currency: string }
  | { kind: 'credits'; value: number; currency: string }
  | { kind: 'subscription'; interval: 'monthly' | 'yearly'; shopCreated: boolean }
)

export const liveCheckoutId = /^cs_live_[A-Za-z0-9]{10,150}$/

export function trackStripeCheckout(sessionId: unknown, params: BeginCheckout) {
  if (!trackAnalytics('begin_checkout', params)) return
  if (typeof sessionId !== 'string' || !liveCheckoutId.test(sessionId)) return
  try { sessionStorage.setItem(PENDING_CHECKOUT, sessionId) } catch { /* Storage is unavailable. */ }
}

export function hasPendingCheckout(sessionId: string) {
  if (!liveCheckoutId.test(sessionId) || !hasAnalyticsConsent()) return false
  try { return sessionStorage.getItem(PENDING_CHECKOUT) === sessionId } catch { return false }
}

export async function reportConfirmedCheckout(sessionId: string, result: ConfirmedCheckout) {
  function report() {
    if (!hasPendingCheckout(sessionId)) return
    sessionStorage.removeItem(PENDING_CHECKOUT)
    let reported: string[] = []
    try { reported = JSON.parse(localStorage.getItem(REPORTED_CHECKOUTS) ?? '[]') } catch { /* Storage is unavailable. */ }
    if (Array.isArray(reported) && reported.includes(result.conversionId)) return
    try {
      localStorage.setItem(REPORTED_CHECKOUTS, JSON.stringify([...(Array.isArray(reported) ? reported.slice(-49) : []), result.conversionId]))
    } catch { /* The same-tab marker still guards against reloads. */ }

    if (result.kind === 'subscription') {
      if (result.shopCreated) trackAnalytics('shop_created', { method: 'stripe' })
      trackAnalytics('subscription_started', { billing_interval: result.interval })
      return
    }

    const items = result.kind === 'order'
      ? listingAnalyticsItem(result.itemId, result.unitPrice, result.quantity)
      : [{ item_id: 'credit_topup', price: result.value, quantity: 1 }]
    if (items.length) {
      trackAnalytics('purchase', { items, currency: result.currency, value: result.value, transaction_id: result.conversionId })
    }
  }

  if (navigator.locks) await navigator.locks.request(`3dprintingbg:ga4:${result.conversionId}`, report)
  else report()
}
