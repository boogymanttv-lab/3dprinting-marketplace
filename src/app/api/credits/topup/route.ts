import { NextResponse } from 'next/server'

/**
 * Credits are no longer sold (Mission 005C): the new pricing is direct EUR plans.
 * No Checkout Session is created here for any account, whatever the Stripe mode.
 * Existing balances and history stay untouched in the database.
 * 005E: the old Stripe account and its webhook handling were removed completely; nothing here can create or credit a payment.
 */
export async function POST() {
  return NextResponse.json(
    { error: 'Кредитите вече не се продават. Наличният баланс остава използваем.' },
    { status: 410, headers: { 'Cache-Control': 'no-store' } },
  )
}
