/** Mission 006 (Manufacturing Network): shared, dependency-free vocabulary, validation and money rules (used by the browser, the API routes and the tests). */

export const MFG_FLAG = 'PRINTINGBG_MANUFACTURING'
/** The whole manufacturing area (configurator, matching, structured offers, production stages) is off unless PRINTINGBG_MANUFACTURING=on. Old requests/offers/orders always work. */
export function manufacturingEnabled(env: Record<string, string | undefined> = process.env): boolean { return env[MFG_FLAG] === 'on' }
/** Browser-safe form of the same switch (next.config inlines PRINTINGBG_MANUFACTURING at build time). */
export const MANUFACTURING_PUBLIC = process.env.NEXT_PUBLIC_PRINTINGBG_MANUFACTURING === 'on'

export const TECHNOLOGIES = ['fdm', 'sla', 'msla', 'sls', 'mjf', 'dlp', 'polyjet', 'other'] as const
export const MATERIALS = ['pla', 'petg', 'abs', 'asa', 'tpu', 'nylon', 'resin', 'wood_fill', 'carbon_fiber', 'metal_powder', 'pc', 'other'] as const
export const FINISHINGS = ['sanding', 'painting', 'assembly', 'vapor_smoothing', 'dyeing'] as const
export const SERVICES = ['modeling', 'sanding', 'painting', 'assembly', 'vapor_smoothing', 'dyeing', 'packaging'] as const
export const QUALITIES = ['draft', 'standard', 'fine', 'ultra'] as const
export const DELIVERIES = ['courier', 'pickup', 'either'] as const
export const AVAILABILITIES = ['available', 'limited', 'unavailable'] as const
export const STAGES = ['confirmed', 'preparation', 'in_production', 'finishing', 'quality_check', 'ready_to_ship', 'shipped', 'completed'] as const
export type Technology = (typeof TECHNOLOGIES)[number]
export type Material = (typeof MATERIALS)[number]
export type Stage = (typeof STAGES)[number]
export type Availability = (typeof AVAILABILITIES)[number]

export const TECHNOLOGY_LABELS: Record<Technology, string> = { fdm: 'FDM', sla: 'SLA', msla: 'MSLA', sls: 'SLS', mjf: 'MJF', dlp: 'DLP', polyjet: 'PolyJet', other: 'Друга' }
export const MATERIAL_LABELS_MFG: Record<Material, string> = {
  pla: 'PLA', petg: 'PETG', abs: 'ABS', asa: 'ASA', tpu: 'TPU', nylon: 'Nylon', resin: 'Резин', wood_fill: 'Wood Fill', carbon_fiber: 'Carbon Fiber', metal_powder: 'Метален прах', pc: 'PC', other: 'Друг',
}
export const FINISHING_LABELS: Record<string, string> = { sanding: 'Шлайфане', painting: 'Боядисване', assembly: 'Сглобяване', vapor_smoothing: 'Изглаждане с пари', dyeing: 'Оцветяване', modeling: '3D моделиране', packaging: 'Опаковка' }
export const QUALITY_LABELS: Record<string, string> = { draft: 'Чернова', standard: 'Стандартно', fine: 'Фино', ultra: 'Ултра фино' }
export const DELIVERY_LABELS: Record<string, string> = { courier: 'Куриер', pickup: 'Лично вземане', either: 'Куриер или лично' }
export const AVAILABILITY_LABELS: Record<Availability, string> = { available: 'Приема поръчки', limited: 'Ограничен капацитет', unavailable: 'Не приема' }
export const STAGE_LABELS: Record<Stage, string> = {
  confirmed: 'Потвърдена', preparation: 'Подготовка', in_production: 'В производство', finishing: 'Финализиране', quality_check: 'Контрол на качеството',
  ready_to_ship: 'Готова за изпращане', shipped: 'Изпратена', completed: 'Завършена',
}

export const MODEL_EXTS = ['stl', 'obj', '3mf', 'step', 'stp'] as const
export const IMAGE_EXTS = ['png', 'jpg', 'webp'] as const
export const MODEL_MAX_BYTES = 25 * 1024 * 1024
export const IMAGE_MAX_BYTES = 5 * 1024 * 1024
export const MAX_FILES = 10
export const PREVIEWABLE = new Set(['stl', 'obj', '3mf'])

const oneOf = <T extends string>(list: readonly T[], v: unknown): v is T => typeof v === 'string' && (list as readonly string[]).includes(v)
const num = (v: unknown, min: number, max: number): number | null | undefined => {
  if (v === null || v === undefined || v === '') return null
  const n = typeof v === 'number' ? v : Number(String(v).replace(',', '.'))
  return Number.isFinite(n) && n >= min && n <= max ? n : undefined
}
const text = (v: unknown, max: number): string | null => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)

export interface RequestSpec {
  title: string; description: string; quantity: number
  technology: Technology | null; material: Material | null; color: string | null; quality: (typeof QUALITIES)[number] | null
  finishing: string[]; size_x_mm: number | null; size_y_mm: number | null; size_z_mm: number | null
  unit: 'mm' | 'cm' | 'in'
  budget_min: number | null; budget_max: number | null; deadline: string | null; city: string | null
  delivery: (typeof DELIVERIES)[number]; needs_modeling: boolean; category_id: string | null
}

const UNIT_TO_MM: Record<string, number> = { mm: 1, cm: 10, in: 25.4 }

/** Validates a configurator submission. Dimensions are accepted in mm/cm/in and stored in mm. The result carries every field or one machine error code. */
export function parseRequestSpec(input: unknown, today: Date = new Date()): { ok: true; value: RequestSpec } | { ok: false; error: string } {
  const b = (input ?? {}) as Record<string, unknown>
  const title = text(b.title, 120); const description = text(b.description, 4000)
  if (!title || title.length < 3) return { ok: false, error: 'title' }
  if (!description || description.length < 10) return { ok: false, error: 'description' }
  const quantity = Number(b.quantity ?? 1)
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100000) return { ok: false, error: 'quantity' }
  const technology = b.technology ? (oneOf(TECHNOLOGIES, b.technology) ? b.technology : null) : null
  if (b.technology && !technology) return { ok: false, error: 'technology' }
  const material = b.material ? (oneOf(MATERIALS, b.material) ? b.material : null) : null
  if (b.material && !material) return { ok: false, error: 'material' }
  const quality = b.quality ? (oneOf(QUALITIES, b.quality) ? b.quality : null) : null
  if (b.quality && !quality) return { ok: false, error: 'quality' }
  const finishing = Array.isArray(b.finishing) ? [...new Set(b.finishing.filter((f): f is string => typeof f === 'string'))] : []
  if (finishing.some(f => !(FINISHINGS as readonly string[]).includes(f))) return { ok: false, error: 'finishing' }
  const unit = b.unit === 'cm' || b.unit === 'in' ? b.unit : 'mm'
  const f = UNIT_TO_MM[unit]
  const dims = ['size_x', 'size_y', 'size_z'].map(k => num(b[k], 0.01, 5000 / f))
  if (dims.some(d => d === undefined)) return { ok: false, error: 'size' }
  const present = dims.filter(d => d !== null).length
  if (present !== 0 && present !== 3) return { ok: false, error: 'size' }
  const mm = dims.map(d => (d == null ? null : Math.round(d * f * 100) / 100))
  const bmin = num(b.budget_min, 0, 10_000_000); const bmax = num(b.budget_max, 0, 10_000_000)
  if (bmin === undefined || bmax === undefined || (bmin !== null && bmax !== null && bmax < bmin)) return { ok: false, error: 'budget' }
  let deadline: string | null = null
  if (b.deadline) {
    const d = typeof b.deadline === 'string' ? new Date(`${b.deadline}T00:00:00Z`) : null
    const start = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()))
    if (!d || Number.isNaN(d.getTime()) || d < start || d.getTime() - start.getTime() > 730 * 86400000) return { ok: false, error: 'deadline' }
    deadline = String(b.deadline).slice(0, 10)
  }
  const delivery = b.delivery ? (oneOf(DELIVERIES, b.delivery) ? b.delivery : null) : 'either'
  if (!delivery) return { ok: false, error: 'delivery' }
  return {
    ok: true,
    value: {
      title, description, quantity, technology, material, color: text(b.color, 40), quality, finishing, size_x_mm: mm[0], size_y_mm: mm[1], size_z_mm: mm[2], unit,
      budget_min: bmin, budget_max: bmax, deadline, city: text(b.city, 80), delivery, needs_modeling: b.needs_modeling === true,
      category_id: typeof b.category_id === 'string' && /^[0-9a-f-]{36}$/i.test(b.category_id) ? b.category_id : null,
    },
  }
}

/** Content sniffing of an uploaded model/image: the extension is only a hint, the bytes decide. Returns the canonical extension or null. */
export function sniffUpload(bytes: Uint8Array, declaredExt: string): { ext: string; kind: 'model' | 'image' } | null {
  const ext = declaredExt.toLowerCase().replace(/^\./, '')
  const ascii = (n: number, from = 0) => String.fromCharCode(...bytes.slice(from, from + n))
  if (bytes.length < 16) return null
  if (ext === 'png') return ascii(8, 0) === '\x89PNG\r\n\x1a\n' ? { ext: 'png', kind: 'image' } : null
  if (ext === 'jpg' || ext === 'jpeg') return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff ? { ext: 'jpg', kind: 'image' } : null
  if (ext === 'webp') return ascii(4, 0) === 'RIFF' && ascii(4, 8) === 'WEBP' ? { ext: 'webp', kind: 'image' } : null
  if (ext === '3mf') return bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 3 && bytes[3] === 4 ? { ext: '3mf', kind: 'model' } : null
  if (ext === 'step' || ext === 'stp') return ascii(13, 0).toUpperCase() === 'ISO-10303-21;' || /^\s*ISO-10303-21/.test(ascii(Math.min(bytes.length, 64))) ? { ext: ext === 'stp' ? 'stp' : 'step', kind: 'model' } : null
  if (ext === 'obj') {
    const head = new TextDecoder('utf-8', { fatal: false }).decode(bytes.slice(0, 2048))
    return !head.includes('\u0000') && /^\s*(#|mtllib|o |g |v |vn |vt |usemtl|s )/m.test(head) && /^v\s/m.test(head) ? { ext: 'obj', kind: 'model' } : null
  }
  if (ext === 'stl') {
    // ASCII STL starts with "solid" and has a "facet"; binary STL has an 80-byte header and a triangle count that matches the size (checked by the caller with the full size)
    const head = ascii(Math.min(bytes.length, 512))
    if (/^\s*solid[\s\S]*facet/.test(head)) return { ext: 'stl', kind: 'model' }
    return bytes.length >= 84 ? { ext: 'stl', kind: 'model' } : null
  }
  return null
}

/** Binary STL size must equal 84 + 50*triangles; ASCII STL is exempt. */
export function binaryStlSizeOk(header: Uint8Array, totalBytes: number): boolean {
  if (/^\s*solid/.test(String.fromCharCode(...header.slice(0, 5)))) return true
  if (header.length < 84) return false
  const tri = new DataView(header.buffer, header.byteOffset, header.byteLength).getUint32(80, true)
  return 84 + 50 * tri === totalBytes
}

export interface OfferService { name: string; price: number }
export interface OfferInput { unit_price: number; quantity: number; services: OfferService[]; shipping_price: number; eta_days: number | null; message: string | null; valid_days: number }

/** The ONLY price rule: total = unit × quantity + services + shipping, rounded to cents. The database recomputes it; the browser shows exactly this. */
export function offerTotal(unit: number, quantity: number, services: OfferService[], shipping: number): number {
  const cents = Math.round(unit * 100) * quantity + services.reduce((s, x) => s + Math.round(x.price * 100), 0) + Math.round(shipping * 100)
  return cents / 100
}

export function parseOffer(input: unknown): { ok: true; value: OfferInput } | { ok: false; error: string } {
  const b = (input ?? {}) as Record<string, unknown>
  const unit = num(b.unit_price, 0.01, 1_000_000); const quantity = Number(b.quantity ?? 1)
  if (typeof unit !== 'number') return { ok: false, error: 'unit_price' }
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 999999) return { ok: false, error: 'quantity' }
  const shippingRaw = num(b.shipping_price ?? 0, 0, 100000)
  if (shippingRaw === undefined) return { ok: false, error: 'shipping_price' }
  const shipping = shippingRaw ?? 0
  const raw = Array.isArray(b.services) ? b.services : []
  if (raw.length > 8) return { ok: false, error: 'services' }
  const services: OfferService[] = []
  for (const s of raw) {
    const name = text((s as Record<string, unknown>)?.name, 60); const price = num((s as Record<string, unknown>)?.price, 0, 1_000_000)
    if (!name || typeof price !== 'number') return { ok: false, error: 'services' }
    services.push({ name, price: Math.round(price * 100) / 100 })
  }
  const eta = b.eta_days === null || b.eta_days === undefined || b.eta_days === '' ? null : Number(b.eta_days)
  if (eta !== null && (!Number.isInteger(eta) || eta < 1 || eta > 365)) return { ok: false, error: 'eta_days' }
  const validDays = Number(b.valid_days ?? 7)
  if (!Number.isInteger(validDays) || validDays < 1 || validDays > 30) return { ok: false, error: 'valid_days' }
  if (offerTotal(unit, quantity, services, shipping) > 99_999_999) return { ok: false, error: 'unit_price' }
  return { ok: true, value: { unit_price: Math.round(unit * 100) / 100, quantity, services, shipping_price: Math.round(shipping * 100) / 100, eta_days: eta, message: text(b.message, 1000), valid_days: validDays } }
}

export const STAGE_ORDER_STATUS: Partial<Record<Stage, string>> = { shipped: 'shipped', completed: 'completed' }

/** Maps the raised database messages of the 006 functions to an HTTP answer (no internals leak). */
export function mfgErrorResponse(message: string | undefined): { status: number; error: string } {
  const m = message ?? ''
  const table: [RegExp, number, string][] = [
    [/not_owner|not_found/, 403, 'Нямаш достъп до това действие.'],
    [/request_closed/, 409, 'Заявката вече не е отворена.'],
    [/offer_closed|Офертата е изтекла/, 409, 'Офертата вече не е активна.'],
    [/invalid_offer|invalid_kind|invalid_stage/, 400, 'Невалидни данни.'],
    [/too_many_files/, 409, 'Достигнат е максималният брой файлове.'],
    [/too_large/, 413, 'Файлът е твърде голям.'],
    [/rate_limited|лимит/, 429, 'Твърде много действия. Опитай по-късно.'],
    [/not_custom_order|order_not_accepted/, 409, 'Поръчката още не е приета за производство.'],
  ]
  for (const [re, status, error] of table) if (re.test(m)) return { status, error }
  return { status: 503, error: 'Временно недостъпно. Опитай отново.' }
}
