import Stripe from 'stripe'
import { NextResponse } from 'next/server'
import { createAdminClient } from './supabase/admin'
import { createClient } from './supabase/server'
import { BillingError, check, liveSettings, sandboxSettings } from './billing/policy'

export async function sandbox() {
  const { key, platform, base, database } = sandboxSettings(process.env)
  const admin = createAdminClient()
  let marker = admin.from('billing_sandbox').select('platform').eq('platform', platform)
  if (database.ref) marker = marker.eq('supabase_project_ref', database.ref)
  const { data } = await marker.single()
  check(data, 503, 'Липсва Sandbox база за този акаунт.')
  const stripe = new Stripe(key, { maxNetworkRetries: 2 })
  const account = await stripe.accounts.retrieveCurrent()
  check(account.id === platform, 503, 'Несъответствие на Stripe акаунта.')
  return { stripe, admin, platform, base, live: false }
}

export async function billing() {
  if (process.env.STRIPE_MODE !== 'live') return sandbox()
  const { key, platform, base, ref } = liveSettings(process.env)
  const admin = createAdminClient()
  const { data } = await admin.from('billing_live_configuration').select('platform')
    .eq('platform', platform).eq('project_ref', ref).single()
  check(data, 503, 'Липсва потвърждение за Live базата и акаунта.')
  const stripe = new Stripe(key, { maxNetworkRetries: 2 })
  const [account, balance] = await Promise.all([stripe.accounts.retrieveCurrent(), stripe.balance.retrieve()])
  check(account.id === platform && balance.livemode === true, 503, 'Несъответствие на Stripe акаунта или режима.')
  return { stripe, admin, platform, base, live: true }
}

// Database-only context for scheduled work that never talks to Stripe (limits, notifications, e-mail outbox). The same Production/Sandbox
// confirmation as billing(), without the two Stripe calls billing() makes on every use: an empty queue costs no Stripe request.
export async function billingDb() {
  const admin = createAdminClient()
  if (process.env.STRIPE_MODE !== 'live') {
    const { platform, base, database } = sandboxSettings(process.env)
    let marker = admin.from('billing_sandbox').select('platform').eq('platform', platform)
    if (database.ref) marker = marker.eq('supabase_project_ref', database.ref)
    const { data } = await marker.single()
    check(data, 503, 'Липсва Sandbox база за този акаунт.')
    return { admin, platform, base, live: false as const }
  }
  const { platform, base, ref } = liveSettings(process.env)
  const { data } = await admin.from('billing_live_configuration').select('platform').eq('platform', platform).eq('project_ref', ref).single()
  check(data, 503, 'Липсва потвърждение за Live базата и акаунта.')
  return { admin, platform, base, live: true as const }
}

export type BillingContext = Awaited<ReturnType<typeof billing>>

export async function authenticated() {
  if (process.env.STRIPE_MODE === 'live') liveSettings(process.env)
  else sandboxSettings(process.env)
  const db = await createClient()
  const { data: { user } } = await db.auth.getUser()
  check(user, 401, 'Необходим е вход.')
  return { ...await billing(), user }
}

export async function billingResponse(action: () => Promise<object>) {
  try {
    return NextResponse.json(await action(), { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    // operators need the cause of a refused or failed billing request (status, message, where); no secret is part of these
    const where = error instanceof Error ? (error.stack ?? '').split('\n').slice(1, 3).map(l => l.trim()).join(' | ') : ''
    if (!(error instanceof BillingError) || error.status >= 500) {
      console.error('[billing]', error instanceof BillingError ? error.status : 'error', error instanceof Error ? error.message.slice(0, 200) : 'failed', where.slice(0, 300))
    }
    if (error instanceof BillingError) return NextResponse.json({ error: error.message }, { status: error.status })
    return NextResponse.json({ error: 'Платежната услуга е временно недостъпна.' }, { status: 503 })
  }
}
