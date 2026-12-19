import { NextResponse } from 'next/server'
import { cronGate, noStore } from '@/lib/cron/auth'
import { tracked } from '@/lib/billing/scheduler'
import { manufacturingEnabled } from '@/lib/manufacturing/spec'
import { cleanStudioInputs } from '@/lib/studio/input-cleanup'
import { generationEnabled, resumeStudioGenerations } from '@/lib/studio/generation'
import { reconcileStudioPurchaseStates,resumePaidStudio } from '@/lib/studio/purchase'
import { runMatching } from '@/lib/manufacturing/server'

export const dynamic = 'force-dynamic'
export const maxDuration = 90
/** 006: 404 unless PRINTINGBG_MANUFACTURING=on. Idempotent bookkeeping only, NO e-mail: expires requests and offers, ranks requests that were not matched yet, removes uploads that were never confirmed.
 *  Deadline reminders and "new request for you" / "new offer" notices are derived from real rows in the notification feed, so there is nothing to send twice. */
export async function GET(request: Request) {
  // Reuse the existing authenticated hourly schedule; Studio is independently gated.
  if (generationEnabled() && !cronGate(request, { enabled: true })) {
    try { await resumePaidStudio(); await resumeStudioGenerations(); await reconcileStudioPurchaseStates(); await cleanStudioInputs() } catch { console.error('[studio] resume unavailable') }
    if (!manufacturingEnabled()) return NextResponse.json({ studio: 'checked' }, { headers: noStore })
  }
  const denied = cronGate(request, { enabled: manufacturingEnabled() })
  if (denied) return denied
  try {
    const report = await tracked('manufacturing', async admin => {
      const tick = await admin.rpc('manufacturing_tick'); if (tick.error) throw new Error('manufacturing_tick')
      const { data: pending } = await admin.from('request_ops').select('request_id, requests!inner(kind, status)').is('matched_at', null).eq('requests.kind', 'manufacturing').eq('requests.status', 'open').limit(50)
      let matched = 0
      for (const p of pending ?? []) matched += await runMatching(admin, p.request_id).catch(() => 0)
      const stale = new Date(Date.now() - 86400000).toISOString()
      const { data: orphans } = await admin.from('request_files').select('id, path').eq('state', 'pending').lt('created_at', stale).limit(100)
      if (orphans?.length) { await admin.storage.from('request-files').remove(orphans.map(o => o.path)); await admin.from('request_files').delete().in('id', orphans.map(o => o.id)) }
      return { ...(tick.data as object), matches_created: matched, orphan_uploads_removed: orphans?.length ?? 0 }
    })
    return NextResponse.json(report, { headers: noStore })
  } catch { console.error('[manufacturing] tick unavailable'); return NextResponse.json({ error: 'unavailable' }, { status: 503, headers: noStore }) }
}
