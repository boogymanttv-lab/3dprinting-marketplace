import { NextResponse } from 'next/server'

/**
 * Mission 005D: the credit system is retired. No credit operation (purchase, spend, grant) is possible any more.
 * Historical records and the remaining administrative balance stay untouched in the database.
 * 005E: the old Stripe account and its webhook handling were removed; no code path credits a balance any more.
 * New paid services are modelled directly in EUR.
 */
const gone = () => NextResponse.json(
  { error: 'Кредитите са прекратени. Новите услуги ще се плащат директно в евро.' },
  { status: 410, headers: { 'Cache-Control': 'no-store' } },
)
export const POST = gone
export const GET = gone
