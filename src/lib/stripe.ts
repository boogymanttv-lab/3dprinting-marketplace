import Stripe from 'stripe'
import { NextResponse } from 'next/server'
import { createAdminClient } from './supabase/admin'
import { createClient } from './supabase/server'
import { BillingError, check, sandboxSettings } from './billing/policy'

export async function sandbox() {
  const { key, platform, base } = sandboxSettings(process.env)
  const admin = createAdminClient()
  const { data } = await admin.from('billing_sandbox').select('platform').eq('platform', platform).single()
  check(data, 503, 'Липсва Sandbox база за този акаунт.')
  const stripe = new Stripe(key, { maxNetworkRetries: 2 })
  const account = await stripe.accounts.retrieveCurrent()
  check(account.id === platform, 503, 'Несъответствие на Stripe акаунта.')
  return { stripe, admin, platform, base }
}

export type BillingContext = Awaited<ReturnType<typeof sandbox>>

export async function authenticated() {
  sandboxSettings(process.env)
  const db = await createClient()
  const { data: { user } } = await db.auth.getUser()
  check(user, 401, 'Необходим е вход.')
  return { ...await sandbox(), user }
}

export async function billingResponse(action: () => Promise<object>) {
  try {
    return NextResponse.json(await action(), { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    if (error instanceof BillingError) return NextResponse.json({ error: error.message }, { status: error.status })
    return NextResponse.json({ error: 'Платежната услуга е временно недостъпна.' }, { status: 503 })
  }
}
