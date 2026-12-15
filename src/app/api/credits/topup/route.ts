import { NextResponse } from 'next/server'

/**
 * Credits are no longer sold (Mission 005C): the new pricing is direct EUR plans.
 * No Checkout Session is created here for any account, whatever the Stripe mode.
 * Payments already started before this change are still credited by the webhook
 * (`lib/billing/webhook.ts`, `legacy-webhook.ts`), and existing balances, history
 * and spending (`/api/credits/purchase`) are untouched.
 */
export async function POST() {
  return NextResponse.json(
    { error: 'Кредитите вече не се продават. Наличният баланс остава използваем.' },
    { status: 410, headers: { 'Cache-Control': 'no-store' } },
  )
}
