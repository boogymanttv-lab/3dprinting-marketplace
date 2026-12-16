import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cardPaymentStatus } from '../src/lib/billing/availability.ts'

test('Live with the card flag off is "upcoming", whatever else is set', () => {
  assert.equal(cardPaymentStatus({ STRIPE_MODE: 'live' }), 'upcoming')
  assert.equal(cardPaymentStatus({ STRIPE_MODE: 'live', PRINTINGBG_ENABLE_LIVE_CARD: 'false', PRINTINGBG_LIVE_PILOT_SHOPS: 'a' }), 'upcoming')
})
test('Live with the flag on needs pilot shops, otherwise it is still upcoming', () => {
  assert.equal(cardPaymentStatus({ STRIPE_MODE: 'live', PRINTINGBG_ENABLE_LIVE_CARD: 'true' }), 'upcoming')
  assert.equal(cardPaymentStatus({ STRIPE_MODE: 'live', PRINTINGBG_ENABLE_LIVE_CARD: 'true', PRINTINGBG_LIVE_PILOT_SHOPS: ' x , y' }), 'pilot')
})
test('non-live Stripe (Sandbox) reports available', () => {
  assert.equal(cardPaymentStatus({ STRIPE_MODE: 'sandbox' }), 'available')
})
