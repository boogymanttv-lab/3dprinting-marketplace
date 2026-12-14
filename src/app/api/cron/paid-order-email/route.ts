import { timingSafeEqual } from 'node:crypto'
import { billing, billingResponse } from '@/lib/stripe'
import { check } from '@/lib/billing/policy'
import { drainPaidEmails } from '@/lib/billing/paid-email-outbox'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

export function GET(request: Request) {
  return billingResponse(async () => {
    const secret = process.env.CRON_SECRET
    const supplied = Buffer.from(request.headers.get('authorization') ?? '')
    check(secret && secret.length >= 32, 404)
    const expected = Buffer.from('Bearer ' + secret)
    check(supplied.length === expected.length && timingSafeEqual(supplied, expected), 401)
    check(process.env.STRIPE_MODE === 'live' && process.env.PRINTINGBG_ENABLE_PAID_EMAIL === 'true' &&
      process.env.RESEND_API_KEY, 404)
    const { live, admin } = await billing()
    check(live, 404)
    return drainPaidEmails(admin, { limit: 5 })
  })
}
