import type Stripe from 'stripe'
import { BillingError, livePilotAllows } from './policy'
import { sellerReadiness } from './connect'

// The seller-facing state of card payments (Stripe Connect). The panel must never offer onboarding while the feature is off or the shop is
// outside the pilot, and must show the real Stripe state once it is on. A refused action was previously reported as "Невалидни платежни данни".
export type ConnectState =
  | 'disabled' | 'pilot_restricted' | 'not_connected' | 'onboarding_incomplete'
  | 'verification_pending' | 'info_required' | 'enabled' | 'config_error'

export const connectMessages: Record<ConnectState, string> = {
  disabled: 'Картовите плащания предстоят.',
  pilot_restricted: 'Картовите плащания се пускат поетапно и още не са достъпни за твоя магазин.',
  not_connected: 'Свържи Stripe акаунт, за да получаваш плащания с карта директно за поръчките си.',
  onboarding_incomplete: 'Регистрацията в Stripe е започната, но не е завършена. Довърши стъпките.',
  verification_pending: 'Stripe проверява данните ти. Не се изискват допълнителни действия от теб в момента.',
  info_required: 'Stripe изисква допълнителна информация или поправка на данни, за да активира плащанията.',
  enabled: 'Свързан — купувачите вече могат да плащат с карта.',
  config_error: 'Не можем да получим състоянието на плащанията от Stripe. Опитай по-късно.',
}

export function connectAvailability(env: NodeJS.ProcessEnv, shopId: string): 'disabled' | 'pilot_restricted' | 'open' {
  if (env.STRIPE_MODE !== 'live') return 'open' // the isolated Sandbox is always available
  if (env.PRINTINGBG_ENABLE_LIVE_CONNECT !== 'true') return 'disabled'
  return livePilotAllows(env, 'CONNECT', shopId) ? 'open' : 'pilot_restricted'
}

// Throws a precise, user-facing refusal instead of the generic validation message.
export function assertConnectOpen(env: NodeJS.ProcessEnv, shopId: string) {
  const availability = connectAvailability(env, shopId)
  if (availability !== 'open') throw new BillingError(403, connectMessages[availability])
}

export function accountState(account: Stripe.V2.Core.Account, live: boolean): ConnectState {
  const { compatible, ready } = sellerReadiness(account, live)
  if (!compatible) return 'config_error'
  if (ready) return 'enabled'
  const entries = Array.isArray(account.requirements?.entries) ? account.requirements.entries : []
  const status = account.requirements?.summary?.minimum_deadline?.status
  if (status === 'past_due' || entries.some(entry => entry.errors?.length || entry.minimum_deadline?.status === 'past_due')) return 'info_required'
  if (status === 'currently_due' || entries.some(entry => entry.minimum_deadline?.status === 'currently_due')) return 'onboarding_incomplete'
  return 'verification_pending'
}

// Whether the panel may offer the onboarding button for a state.
export function canStartOnboarding(state: ConnectState) {
  return state === 'not_connected' || state === 'onboarding_incomplete' || state === 'info_required'
}
