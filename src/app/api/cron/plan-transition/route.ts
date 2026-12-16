import { cronGate } from '@/lib/cron/auth'
import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { runPlanTransitionCycle } from '@/lib/plans/notifications'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

// Scheduler for the subscription transition (Mission 005G). It is NOT registered in vercel.json: nothing runs it until the owner schedules it
// (a Vercel cron entry, or any scheduler that sends `Authorization: Bearer $CRON_SECRET`). It does nothing unless PRINTINGBG_PLAN_TRANSITION=true,
// and it sends e-mail only when PRINTINGBG_PLAN_NOTIFICATIONS=true. Every step is idempotent, so a repeated or overlapping run is harmless.
export async function GET(request: Request) {
  const denied = cronGate(request, { enabled: process.env.PRINTINGBG_PLAN_TRANSITION === 'true' })
  if (denied) return denied
  try {
    return NextResponse.json(await runPlanTransitionCycle(createAdminClient(), { limit: 10 }))
  } catch (error) {
    console.error('[cron/plan-transition]', error instanceof Error ? error.message : 'failed')
    return NextResponse.json({ error: 'Cycle failed.' }, { status: 500 })
  }
}
