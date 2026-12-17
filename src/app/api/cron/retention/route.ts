import { NextResponse } from 'next/server'
import { cronGate, noStore } from '@/lib/cron/auth'
import { tracked } from '@/lib/billing/scheduler'

export const dynamic = 'force-dynamic'
export const maxDuration = 30
// 404 unless PRINTINGBG_RETENTION_CLEANUP=true. Even then it only REPORTS (dry run) unless the rule's config has auto_apply=true; the rule `data_retention`
// and each policy must also be on with a period set. Deletions are limited to the policy tables listed in retention_run.
export async function GET(request: Request) {
  const denied = cronGate(request, { enabled: process.env.PRINTINGBG_RETENTION_CLEANUP === 'true' })
  if (denied) return denied
  try {
    const report = await tracked('retention', async admin => {
      const { data: rule } = await admin.from('legal_rules').select('enabled, config').eq('key', 'data_retention').maybeSingle()
      if (rule?.enabled !== true) return { skipped: 1 }
      const apply = (rule.config as Record<string, unknown> | null)?.auto_apply === true
      const { data, error } = await admin.rpc('retention_run', { p_apply: apply, p_actor: null, p_role: 'system' })
      if (error) throw new Error('retention')
      return data as Record<string, unknown>
    })
    return NextResponse.json(report, { headers: noStore })
  } catch { console.error('[retention] unavailable'); return NextResponse.json({ error: 'unavailable' }, { status: 503, headers: noStore }) }
}
