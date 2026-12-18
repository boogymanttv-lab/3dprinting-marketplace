/**
 * What the public may be told about card payments. It reflects what the server can really do, not just STRIPE_MODE:
 *  - 'available': card payments work for everyone (non-live Stripe, or Live with the CARD flag on and no pilot limit);
 *  - 'pilot':     Live with the CARD flag on, but only for the shops listed in PRINTINGBG_LIVE_PILOT_SHOPS;
 *  - 'upcoming':  Live and the CARD flag is off (the Production state while Live payments are disabled).
 * Pure function of the environment; it never enables anything.
 */
export type CardPaymentStatus = 'available' | 'pilot' | 'upcoming'

export function cardPaymentStatus(env: Record<string, string | undefined>): CardPaymentStatus {
  if (env.STRIPE_MODE !== 'live') return 'available'
  if (env.PRINTINGBG_ENABLE_LIVE_CARD !== 'true') return 'upcoming'
  if (env.PRINTINGBG_ENABLE_PUBLIC_CARD === 'true') return 'available'
  const pilots = (env.PRINTINGBG_LIVE_PILOT_SHOPS ?? '').split(',').map(s => s.trim()).filter(Boolean)
  return pilots.length > 0 ? 'pilot' : 'upcoming'
}

export const CARD_STATUS_LABEL: Record<Exclude<CardPaymentStatus, 'available'>, string> = {
  upcoming: 'Предстои — картовите плащания още не са включени',
  pilot: 'Пилотно — картовите плащания са включени само за избрани магазини',
}
