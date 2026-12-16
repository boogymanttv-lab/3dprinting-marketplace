import { ruleEnabled } from '@/lib/foundation/rules'
import { createAdminClient } from '@/lib/supabase/admin'
import { gpsrLabels, type GpsrFields } from '@/lib/foundation/gpsr'

/** R5: product-safety information on the offer. Renders nothing while `gpsr_listing_fields` is off or nothing was entered. */
export async function GpsrInfo({ listingId }: { listingId: string }) {
  if (!(await ruleEnabled('gpsr_listing_fields'))) return null
  const { data } = await createAdminClient().from('listing_gpsr').select('manufacturer_name, manufacturer_address, manufacturer_email, responsible_person, product_identifier, safety_warnings').eq('listing_id', listingId).maybeSingle()
  if (!data) return null
  const rows = (Object.keys(gpsrLabels) as (keyof GpsrFields)[]).filter(k => data[k])
  if (rows.length === 0) return null
  return (
    <section aria-label="Информация за безопасност" className="rounded-xl border border-line bg-white p-4">
      <h2 className="text-sm font-semibold text-ink">Информация за безопасност</h2>
      <dl className="mt-2 space-y-1 text-sm">
        {rows.map(k => <div key={k}><dt className="inline text-muted">{gpsrLabels[k]}: </dt><dd className="inline text-ink">{data[k]}</dd></div>)}
      </dl>
    </section>
  )
}
