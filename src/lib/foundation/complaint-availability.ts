import { ruleEnabled } from '@/lib/foundation/rules'

// The case interface can be available while legal notices and timed automation remain disabled.
export async function complaintsAvailable() {
  return process.env.PRINTINGBG_COMPLAINTS_UI === 'on' || await ruleEnabled('order_complaints')
}
