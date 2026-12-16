import { NextResponse } from 'next/server'
import { cronGate, noStore } from '@/lib/cron/auth'
import { deliverNotifications, lifecycleCycle, runReconciliation } from '@/lib/billing/scheduler'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

// Scheduler (Mission 005H/005I-C): /api/cron/billing-lifecycle?task=reconcile|limits|notify, registered in vercel.json (UTC, staggered).
// 404 unless PRINTINGBG_BILLING_LIFECYCLE=true and CRON_SECRET is set (>= 32 characters); 401 without `Authorization: Bearer $CRON_SECRET`.
// Every task is idempotent, bounded and exits at once when there is nothing to do; a duplicate or overlapping run is harmless (leases).
const TASKS = { reconcile: runReconciliation, limits: lifecycleCycle, notify: () => deliverNotifications(20) } as const

export async function GET(request: Request) {
  const denied = cronGate(request, { enabled: process.env.PRINTINGBG_BILLING_LIFECYCLE === 'true' })
  if (denied) return denied
  const task = new URL(request.url).searchParams.get('task') as keyof typeof TASKS | null
  if (!task || !Object.hasOwn(TASKS, task)) return NextResponse.json({ error: 'Unknown task' }, { status: 400, headers: noStore })
  try {
    return NextResponse.json({ task, result: await TASKS[task]() }, { headers: noStore })
  } catch (error) {
    console.error('[cron/billing-lifecycle]', task, error instanceof Error ? error.message.slice(0, 150) : 'failed')
    return NextResponse.json({ error: 'Task failed.' }, { status: 500, headers: noStore })
  }
}
