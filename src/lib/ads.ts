/** Own-ads helpers: validation shared by the admin API, the counter route and the tests. No HTML, no scripts. */
export const AD_SLOTS = ['home_left', 'home_right', 'catalog_banner'] as const
export type AdSlot = (typeof AD_SLOTS)[number]
export const AD_STATUSES = ['draft', 'active', 'paused', 'ended'] as const
export type AdStatus = (typeof AD_STATUSES)[number]

export const AD_SLOT_LABELS: Record<AdSlot, string> = { home_left: 'Начална страница — ляво', home_right: 'Начална страница — дясно', catalog_banner: 'Каталог — банер' }
export const AD_IMAGE_MAX_BYTES = 1024 * 1024
export const AD_RECOMMENDED_SIZE = '300×600 px (1:2), PNG, JPEG или WebP до 1 MB'

export interface PublicAd {
  id: string
  title: string
  advertiser: string
  slot: AdSlot
  image_url: string
  image_alt: string
  target_url: string
}

const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/

/** Returns the normalised https URL, or null. Rejects other schemes, credentials, bare IPs, localhost and single-label hosts. */
export function validateTargetUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const text = raw.trim()
  if (!text || text.length > 500 || /\s/.test(text)) return null
  let url: URL
  try { url = new URL(text) } catch { return null }
  if (url.protocol !== 'https:') return null
  if (url.username || url.password) return null
  const host = url.hostname.toLowerCase()
  if (!host.includes('.') || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) return null
  if (IPV4.test(host) || host.includes(':') || host.startsWith('[')) return null
  return url.toString()
}

/** PNG, JPEG or WebP by magic bytes (the client-sent content type is never trusted). */
export function sniffImageType(bytes: Uint8Array): { mime: string; ext: string } | null {
  if (bytes.length > AD_IMAGE_MAX_BYTES || bytes.length < 12) return null
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return { mime: 'image/png', ext: 'png' }
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return { mime: 'image/jpeg', ext: 'jpg' }
  const riff = String.fromCharCode(...bytes.slice(0, 4)), webp = String.fromCharCode(...bytes.slice(8, 12))
  if (riff === 'RIFF' && webp === 'WEBP') return { mime: 'image/webp', ext: 'webp' }
  return null
}

export interface AdInput {
  title: string; advertiser: string; slot: AdSlot; image_alt: string; target_url: string
  status: AdStatus; starts_at: string; ends_at: string; shop_id: string | null
}

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, max) : '')

/** Validates the editable fields; HTML angle brackets and control characters are stripped from every text. */
export function validateAdInput(raw: Record<string, unknown>, partial = false): { value: Partial<AdInput> } | { error: string } {
  const out: Partial<AdInput> = {}
  if (!partial || raw.title !== undefined) { out.title = text(raw.title, 80); if (out.title.length < 3) return { error: 'Заглавието е твърде кратко (мин. 3 знака).' } }
  if (!partial || raw.advertiser !== undefined) { out.advertiser = text(raw.advertiser, 80); if (out.advertiser.length < 2) return { error: 'Въведи рекламодател.' } }
  if (!partial || raw.slot !== undefined) { if (!AD_SLOTS.includes(raw.slot as AdSlot)) return { error: 'Невалидна позиция.' }; out.slot = raw.slot as AdSlot }
  if (!partial || raw.image_alt !== undefined) out.image_alt = text(raw.image_alt, 140)
  if (!partial || raw.target_url !== undefined) { const u = validateTargetUrl(raw.target_url); if (!u) return { error: 'Целевият адрес трябва да е https:// към обществен домейн.' }; out.target_url = u }
  if (!partial || raw.status !== undefined) { if (!AD_STATUSES.includes(raw.status as AdStatus)) return { error: 'Невалиден статус.' }; out.status = raw.status as AdStatus }
  if (!partial || raw.starts_at !== undefined || raw.ends_at !== undefined) {
    const s = new Date(String(raw.starts_at)), e = new Date(String(raw.ends_at))
    if (isNaN(s.getTime()) || isNaN(e.getTime())) return { error: 'Невалидни дати.' }
    if (e <= s) return { error: 'Крайната дата трябва да е след началната.' }
    out.starts_at = s.toISOString(); out.ends_at = e.toISOString()
  }
  if (!partial || raw.shop_id !== undefined) {
    const id = raw.shop_id ? String(raw.shop_id) : null
    if (id && !/^[0-9a-f-]{36}$/i.test(id)) return { error: 'Невалиден магазин.' }
    out.shop_id = id
  }
  return { value: out }
}

/** Counter abuse limiter: fixed window per key, best effort in memory (the DB also refuses clicks above impressions). */
export function createRateLimiter(limit: number, windowMs: number) {
  const hits = new Map<string, { n: number; reset: number }>()
  return (key: string, now = Date.now()) => {
    if (hits.size >= 5000) {
      for (const [k, v] of hits) if (v.reset < now) hits.delete(k)
      if (hits.size >= 5000 && !hits.has(key)) return false
    }
    const h = hits.get(key)
    if (!h || h.reset < now) { hits.set(key, { n: 1, reset: now + windowMs }); return true }
    h.n += 1
    return h.n <= limit
  }
}

/**
 * Whether an impression or click may be counted. With analytics configured the visitor's consent mechanism decides
 * (only an explicit "granted" counts); without analytics nothing identifying is stored, so cookieless counting is allowed.
 */
export function adMeasurementAllowed(analyticsConfigured: boolean, consent: string | null | undefined): boolean {
  return analyticsConfigured ? consent === 'granted' : true
}

// ===== 005J: paid campaigns of sellers (listing / shop promotion and banners). Pure helpers shared by the API routes, the pages and the tests.
export const AD_KINDS = ['banner', 'listing', 'shop'] as const
export type AdKind = (typeof AD_KINDS)[number]
export const AD_KIND_LABELS: Record<AdKind, string> = { listing: 'Промотирана обява', shop: 'Промотиран магазин', banner: 'Рекламен банер' }
export const AD_CAMPAIGN_STATUSES = ['draft', 'pending_review', 'rejected', 'approved', 'scheduled', 'active', 'paused', 'ended', 'canceled'] as const
export type AdCampaignStatus = (typeof AD_CAMPAIGN_STATUSES)[number]
export const AD_CAMPAIGN_STATUS_LABELS: Record<AdCampaignStatus, string> = {
  draft: 'Чернова', pending_review: 'Чака одобрение', rejected: 'Отхвърлена', approved: 'Одобрена — чака плащане', scheduled: 'Платена — предстои',
  active: 'Активна', paused: 'Паузирана', ended: 'Приключила', canceled: 'Отказана',
}
/** What the seller may do next, per status (the database enforces the same rules). */
export const AD_SELLER_ACTIONS: Record<AdCampaignStatus, ('submit' | 'cancel' | 'pay')[]> = {
  draft: ['submit', 'cancel'], pending_review: ['cancel'], rejected: ['submit', 'cancel'], approved: ['pay', 'cancel'],
  scheduled: [], active: [], paused: [], ended: [], canceled: [],
}

export interface AdPlacement {
  key: string; kind: AdKind; label: string; description: string; capacity: number; enabled: boolean
  price_per_day_cents: number | null; price_published: boolean; min_days: number; max_days: number
}

export const formatEur = (cents: number) => new Intl.NumberFormat('bg-BG', { style: 'currency', currency: 'EUR' }).format(cents / 100)
export const adTotalCents = (days: number, perDayCents: number) => days * perDayCents

/** A placement can be bought only when the administrator has published its price. */
export const placementBuyable = (p: Pick<AdPlacement, 'enabled' | 'price_published' | 'price_per_day_cents'>) => p.enabled && p.price_published && p.price_per_day_cents != null && p.price_per_day_cents >= 1

/** Start date (YYYY-MM-DD, UTC day) and duration -> exact window. The ad runs from 00:00 UTC of the start day for whole days. */
export function adWindow(startDate: unknown, days: unknown, now = new Date()): { starts_at: string; ends_at: string } | null {
  if (typeof startDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !Number.isInteger(days) || (days as number) < 1 || (days as number) > 365) return null
  const start = new Date(startDate + 'T00:00:00.000Z')
  if (isNaN(start.getTime()) || start.toISOString().slice(0, 10) !== startDate) return null
  const tomorrow = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)
  if (start.getTime() < tomorrow) return null
  return { starts_at: start.toISOString(), ends_at: new Date(start.getTime() + (days as number) * 86400000).toISOString() }
}

export interface SellerCampaignInput { kind: AdKind; slot: string; listing_id: string | null; title: string; image_alt: string; target_url: string | null; start: string; days: number }
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export function validateSellerCampaign(raw: Record<string, unknown>): { value: SellerCampaignInput } | { error: string } {
  const kind = raw.kind as AdKind
  if (!AD_KINDS.includes(kind)) return { error: 'Избери вид реклама.' }
  if (typeof raw.slot !== 'string' || !/^[a-z_]{3,40}$/.test(raw.slot)) return { error: 'Избери рекламна позиция.' }
  const days = Number(raw.days)
  if (!Number.isInteger(days)) return { error: 'Невалидна продължителност.' }
  if (!adWindow(raw.start, days)) return { error: 'Началната дата трябва да е от утре нататък.' }
  let listing_id: string | null = null
  if (kind === 'listing') { if (typeof raw.listing_id !== 'string' || !UUID_RE.test(raw.listing_id)) return { error: 'Избери обява.' }; listing_id = raw.listing_id }
  let target_url: string | null = null, title = text(raw.title, 80)
  if (kind === 'banner') {
    target_url = validateTargetUrl(raw.target_url)
    if (!target_url) return { error: 'Адресът трябва да е https:// към обществен домейн.' }
    if (title.length < 3) return { error: 'Въведи заглавие на банера (мин. 3 знака).' }
  } else title = title || (kind === 'listing' ? 'Промотирана обява' : 'Промотиран магазин')
  return { value: { kind, slot: raw.slot, listing_id, title, image_alt: text(raw.image_alt, 140), target_url, start: raw.start as string, days } }
}

/** Database error codes (raised by the ad_* functions) -> status and a clear message for the seller. */
const AD_ERRORS: Record<string, [number, string]> = {
  sales_disabled: [409, 'Продажбата на реклама още не е открита.'], prices_not_published: [409, 'Цената на тази позиция още не е обявена.'],
  invalid_placement: [400, 'Невалидна рекламна позиция.'], invalid_duration: [400, 'Продължителността е извън позволения диапазон.'],
  invalid_start: [400, 'Началната дата е твърде близо или твърде далеч.'], not_owner: [403, 'Нямаш активен магазин.'], invalid_listing: [400, 'Обявата не е твоя или не е активна.'],
  too_many_open: [409, 'Имаш твърде много незавършени кампании. Приключи или откажи някоя.'], no_capacity: [409, 'Позицията е заета за тези дати. Избери други дати или друга позиция.'],
  invalid_state: [409, 'Действието не е възможно в текущото състояние.'], not_found: [404, 'Кампанията не е намерена.'], note_required: [400, 'Опиши причината.'], invalid_decision: [400, 'Невалидно решение.'],
}
export function adErrorResponse(message: string | undefined): { status: number; error: string } {
  const code = Object.keys(AD_ERRORS).find(k => message?.includes(k))
  return code ? { status: AD_ERRORS[code][0], error: AD_ERRORS[code][1] } : { status: 500, error: 'Услугата е временно недостъпна.' }
}

export const adsEnabled = (env: NodeJS.ProcessEnv = process.env) => env.PRINTINGBG_ADS === 'on'
export const ctr = (impressions: number, clicks: number) => impressions > 0 ? Math.round((clicks / impressions) * 10000) / 100 : 0

/** 32-hex visitor key for the daily dedupe: HMAC(secret, ip|ua|day). Passed in (node:crypto createHmac) so this module stays importable from client code. */
export function visitorKey(hmac: (alg: string, key: string) => { update(v: string): { digest(enc: 'hex'): string } }, secret: string, ip: string, ua: string, day: string) {
  return hmac('sha256', secret).update([ip, ua, day].join('|')).digest('hex').slice(0, 32)
}
