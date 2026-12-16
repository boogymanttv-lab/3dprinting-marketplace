import { timingSafeEqual } from 'node:crypto'
import { NextResponse } from 'next/server'
import { deliverNotifications, lifecycleCycle, reconcileSubscriptions } from '@/lib/billing/scheduler'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

// Mission 005H scheduler: /api/cron/billing-lifecycle?task=reconcile|limits|notify. NOT registered in vercel.json: nothing runs it until the
// owner schedules it (suggested: reconcile 03:15, limits 06:30, notify 07:00, once a day each; notify also runs after every webhook).
// 404 unless PRINTINGBG_BILLING_LIFECYCLE=true and CRON_SECRET is set; 401 without `Authorization: Bearer $CRON_SECRET`.
const TASKS = { reconcile: () => reconcileSubscriptions(25), limits: lifecycleCycle, notify: () => deliverNotifications(20) } as const

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET
  if (!secret || secret.length < 32 || process.env.PRINTINGBG_BILLING_LIFECYCLE !== 'true') return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const supplied = Buffer.from(request.headers.get('authorization') ?? '')
  const expected = Buffer.from('Bearer ' + secret)
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const task = new URL(request.url).searchParams.get('task') as keyof typeof TASKS | null
  if (!task || !(task in TASKS)) return NextResponse.json({ error: 'Unknown task' }, { status: 400 })
  try {
    return NextResponse.json({ task, result: await TASKS[task]() }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    console.error('[cron/billing-lifecycle]', task, error instanceof Error ? error.message.slice(0, 150) : 'failed')
    return NextResponse.json({ error: 'Task failed.' }, { status: 500 })
  }
}
