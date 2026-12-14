import { timingSafeEqual } from 'node:crypto'
import { sandbox, billingResponse } from '@/lib/stripe'
import { check } from '@/lib/billing/policy'
import { drainPaidEmails } from '@/lib/billing/paid-email-outbox'

export function POST(request: Request) {
  return billingResponse(async () => {
    const key = process.env.PRINTINGBG_SANDBOX_EMAIL_WORKER_TOKEN
    const presented = Buffer.from(request.headers.get('authorization') ?? '')
    check(process.env.STRIPE_MODE === 'sandbox' && key && key.length >= 32,404)
    const expected = Buffer.from('Bearer ' + key)
    check(presented.length === expected.length && timingSafeEqual(presented,expected),404)
    const { admin } = await sandbox()
    const proof = { buyer:0,seller:0 }
    const counts = await drainPaidEmails(admin,{testTransport:async (email,id) => {
      const [,order,audience] = id.split('/')
      check((audience === 'seller' || audience === 'buyer') &&
        email.html.includes('?order=' + order) && email.html.includes('€ ') &&
        email.subject.startsWith(audience === 'buyer' ? 'Поръчката ти е получена' : 'Нова поръчка'),500)
      proof[audience]++
    }})
    return { ...counts, proof }
  })
}
