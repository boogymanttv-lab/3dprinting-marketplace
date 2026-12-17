import { createClient } from '@/lib/supabase/server'
import { AVAILABILITY_LABELS, FINISHING_LABELS, MATERIAL_LABELS_MFG, TECHNOLOGY_LABELS, manufacturingEnabled, type Availability, type Material, type Technology } from '@/lib/manufacturing/spec'

/** Public profile block with what the maker declared (and nothing else). Hidden while the area is off or when the maker does not take custom orders. */
export async function ShopCapabilitiesCard({ shopId }: { shopId: string }) {
  if (!manufacturingEnabled()) return null
  const { data: c } = await (await createClient()).from('shop_capabilities').select('*').eq('shop_id', shopId).eq('accepts_custom', true).eq('admin_disabled', false).maybeSingle()
  if (!c) return null
  const size = c.max_x_mm && c.max_y_mm && c.max_z_mm ? `${c.max_x_mm} × ${c.max_y_mm} × ${c.max_z_mm} мм` : null
  const lead = c.lead_days_min != null || c.lead_days_max != null ? `${c.lead_days_min ?? '?'}–${c.lead_days_max ?? '?'} дни` : null
  const rows: [string, string | null][] = [
    ['Технологии', c.technologies.length ? (c.technologies as Technology[]).map(t => TECHNOLOGY_LABELS[t]).join(', ') : null],
    ['Материали', c.materials.length ? (c.materials as Material[]).map(m => MATERIAL_LABELS_MFG[m]).join(', ') : null],
    ['Максимален размер', size], ['Услуги', c.services.length ? (c.services as string[]).map(s => FINISHING_LABELS[s] ?? s).join(', ') : null],
    ['Ориентировъчен срок', lead], ['Капацитет', c.capacity_per_week != null ? `${c.capacity_per_week} изделия/седмица` : null],
  ]
  return (
    <section aria-labelledby="store-capabilities" className="rounded-xl border border-line p-5">
      <h2 id="store-capabilities" className="text-sm font-medium text-ink">Производствени възможности</h2>
      <p className="mt-1 text-[13px] text-muted">{AVAILABILITY_LABELS[c.availability as Availability]}. Данните са декларирани от производителя.</p>
      <dl className="mt-3 space-y-2 text-sm">{rows.filter(([, v]) => v).map(([k, v]) => <div key={k}><dt className="text-muted">{k}</dt><dd className="font-medium text-ink">{v}</dd></div>)}</dl>
      {c.note && <p className="mt-3 text-[13px] text-muted">{c.note}</p>}
    </section>
  )
}
