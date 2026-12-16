import { timingSafeEqual } from 'node:crypto'
import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { runPlanTransitionCycle } from '@/lib/plans/notifications'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

// Scheduler for the subscription transition (Mission 005G). It is NOT registered in vercel.json: nothing runs it until the owner schedules it
// (a Vercel cron entry, or any scheduler that sends `Authorization: Bearer $CRON_SECRET`). It does nothing unless PRINTINGBG_PLAN_TRANSITION=true,
// and it sends e-mail only when PRINTINGBG_PLAN_NOTIFICATIONS=true. Every step is idempotent, so a repeated or overlapping run is harmless.
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET
  if (!secret || secret.length < 32 || process.env.PRINTINGBG_PLAN_TRANSITION !== 'true') return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const supplied = Buffer.from(request.headers.get('authorization') ?? '')
  const expected = Buffer.from('Bearer ' + secret)
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  try {
    return NextResponse.json(await runPlanTransitionCycle(createAdminClient(), { limit: 10 }))
  } catch (error) {
    console.error('[cron/plan-transition]', error instanceof Error ? error.message : 'failed')
    return NextResponse.json({ error: 'Cycle failed.' }, { status: 500 })
  }
}
