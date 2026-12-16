import { after } from 'next/server'
import { webhook } from '@/lib/billing/webhook'
import { deliverNotifications } from '@/lib/billing/scheduler'

export async function POST(request: Request) {
  const response = await webhook(request, false, true)
  // 005H: notifications created by the event are delivered right away (only when PRINTINGBG_PLAN_NOTIFICATIONS=true), after the response
  if (response.ok) after(() => deliverNotifications(5).catch(() => {}))
  return response
}
