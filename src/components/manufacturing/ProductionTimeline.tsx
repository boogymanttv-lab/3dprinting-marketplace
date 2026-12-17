import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { manufacturingEnabled, type Stage } from '@/lib/manufacturing/spec'
import { ProductionView, type ProductionData } from './ProductionView'

/** Reads the production record of ONE order with the viewer's own session (RLS: the order's buyer or the maker) and signs the photos only after that read succeeded. */
export async function loadProduction(orderId: string): Promise<ProductionData | null> {
  if (!manufacturingEnabled()) return null
  const supabase = await createClient()
  const { data: co } = await supabase.from('custom_orders').select('order_id, stage, due_at').eq('order_id', orderId).maybeSingle()
  if (!co) return null
  const [{ data: events }, { data: rows }] = await Promise.all([
    supabase.from('custom_order_events').select('id, stage, note, at').eq('order_id', orderId).order('at'),
    createAdminClient().from('production_photos').select('id, path, event_id').eq('order_id', orderId).order('created_at'),
  ])
  const admin = createAdminClient()
  const signed = rows?.length ? await admin.storage.from('production-photos').createSignedUrls(rows.map(r => r.path), 3600) : { data: [] as { signedUrl: string }[] }
  const photos = (rows ?? []).flatMap((r, i) => { const url = signed.data?.[i]?.signedUrl; return url ? [{ id: r.id as string, url, event_id: r.event_id as number | null }] : [] })
  return { stage: co.stage as Stage, due_at: co.due_at as string | null, events: (events ?? []) as ProductionData['events'], photos }
}

export async function ProductionTimeline({ orderId }: { orderId: string }) {
  const data = await loadProduction(orderId)
  return data ? <ProductionView data={data} /> : null
}
