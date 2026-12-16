export interface GpsrFields {
  manufacturer_name: string; manufacturer_address: string; manufacturer_email: string
  responsible_person: string; product_identifier: string; safety_warnings: string
}
export const GPSR_REQUIRED: (keyof GpsrFields)[] = ['manufacturer_name', 'manufacturer_address', 'manufacturer_email', 'product_identifier']
const MAX: Record<keyof GpsrFields, number> = { manufacturer_name: 200, manufacturer_address: 400, manufacturer_email: 200, responsible_person: 400, product_identifier: 120, safety_warnings: 2000 }
export const gpsrLabels: Record<keyof GpsrFields, string> = {
  manufacturer_name: 'Производител', manufacturer_address: 'Адрес на производителя', manufacturer_email: 'Имейл за контакт',
  responsible_person: 'Отговорно лице (ако производителят е извън ЕС)', product_identifier: 'Идентификатор на изделието', safety_warnings: 'Предупреждения за безопасност',
}

/** Trims and validates untrusted input; unknown keys are dropped. */
export function parseGpsr(body: unknown): GpsrFields | null {
  if (!body || typeof body !== 'object') return null
  const b = body as Record<string, unknown>
  const out = {} as GpsrFields
  for (const k of Object.keys(MAX) as (keyof GpsrFields)[]) {
    const v = b[k] == null ? '' : b[k]
    if (typeof v !== 'string') return null
    const t = v.trim()
    if (t.length > MAX[k]) return null
    out[k] = t
  }
  if (out.manufacturer_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(out.manufacturer_email)) return null
  return out
}
/** Which required fields are missing (empty list = complete). Used only while the `gpsr_listing_fields` rule is enabled. */
export function gpsrMissing(f: Partial<GpsrFields> | null | undefined): (keyof GpsrFields)[] {
  return GPSR_REQUIRED.filter(k => !f?.[k]?.trim())
}
