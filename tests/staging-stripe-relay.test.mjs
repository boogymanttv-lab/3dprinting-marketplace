import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import test from 'node:test'
import Stripe from 'stripe'
import { verifyRelayEvent } from '../scripts/staging-stripe.mjs'

const stripe = new Stripe('sk_test_fixture')
const secret = 'whsec_' + randomBytes(24).toString('hex')
function signed(shape) {
  const raw = JSON.stringify(shape)
  return [raw,Stripe.webhooks.generateTestHeaderString({payload:raw,secret})]
}

test('Staging relay accepts actual Endive snapshot shape only in its correct scope', () => {
  const fixture = {object:'event',livemode:false,type:'checkout.session.completed',api_version:'2026-11-18.endive'}
  assert.equal(verifyRelayEvent(stripe,'platform',...signed(fixture),secret),fixture.type)
  assert.equal(verifyRelayEvent(stripe,'connect',...signed({...fixture,account:'acct_fixture'}),secret),fixture.type)
  assert.throws(()=>verifyRelayEvent(stripe,'platform',...signed({...fixture,account:'acct_fixture'}),secret))
  assert.throws(()=>verifyRelayEvent(stripe,'platform',...signed({...fixture,api_version:'2017-08-15'}),secret))
  assert.throws(()=>verifyRelayEvent(stripe,'platform',...signed({...fixture,livemode:true}),secret))
})

test('Staging relay validates thin mode and rejects edited bodies and snapshot misrouting', () => {
  const fixture={object:'v2.core.event',livemode:false,type:'v2.core.account[requirements].updated'}
  const [raw,header]=signed(fixture)
  assert.equal(verifyRelayEvent(stripe,'thin',raw,header,secret),fixture.type)
  assert.throws(()=>verifyRelayEvent(stripe,'thin',raw+' ',header,secret))
  assert.throws(()=>verifyRelayEvent(stripe,'platform',raw,header,secret))
  assert.throws(()=>verifyRelayEvent(stripe,'thin',...signed({...fixture,type:'payment_intent.succeeded'}),secret))
})
