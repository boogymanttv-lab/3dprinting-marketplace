/** Own-ads helpers: validation shared by the admin API, the counter route and the tests. No HTML, no scripts. */
export const AD_SLOTS = ['home_left', 'home_right'] as const
export type AdSlot = (typeof AD_SLOTS)[number]
export const AD_STATUSES = ['draft', 'active', 'paused', 'ended'] as const
export type AdStatus = (typeof AD_STATUSES)[number]

export const AD_SLOT_LABELS: Record<AdSlot, string> = { home_left: 'Начална страница — ляво', home_right: 'Начална страница — дясно' }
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
    if (hits.size > 5000) for (const [k, v] of hits) if (v.reset < now) hits.delete(k)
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
