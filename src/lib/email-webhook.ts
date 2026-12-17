import { createHmac, timingSafeEqual } from 'node:crypto'

// D58: Resend webhooks are signed with Svix. Verification works on the ORIGINAL request body (a re-serialised JSON breaks the signature):
// signed content = `${svix-id}.${svix-timestamp}.${body}`, HMAC-SHA256 with the base64 key after the `whsec_` prefix, compared in constant time against every `v1,<base64>` entry
// of the svix-signature header. A timestamp outside the tolerance is refused (replay protection); the database refuses a repeated svix-id (idempotency).
export const WEBHOOK_TOLERANCE_SECONDS = 300
export const MAX_WEBHOOK_BYTES = 65_536

export type SignatureResult = { ok: true } | { ok: false; reason: 'missing_header' | 'bad_timestamp' | 'stale' | 'bad_secret' | 'bad_signature' }

export function verifySvixSignature(rawBody: string, headers: { id: string | null; timestamp: string | null; signature: string | null }, secret: string, nowMs = Date.now()): SignatureResult {
  if (!headers.id || !headers.timestamp || !headers.signature) return { ok: false, reason: 'missing_header' }
  const ts = Number(headers.timestamp)
  if (!Number.isInteger(ts) || ts <= 0) return { ok: false, reason: 'bad_timestamp' }
  if (Math.abs(nowMs / 1000 - ts) > WEBHOOK_TOLERANCE_SECONDS) return { ok: false, reason: 'stale' }
  const raw = secret.startsWith('whsec_') ? secret.slice(6) : secret
  const key = Buffer.from(raw, 'base64')
  if (key.length < 16) return { ok: false, reason: 'bad_secret' }
  const expected = createHmac('sha256', key).update(`${headers.id}.${headers.timestamp}.${rawBody}`).digest()
  for (const part of headers.signature.split(' ')) {
    const [version, value] = part.split(',')
    if (version !== 'v1' || !value) continue
    const given = Buffer.from(value, 'base64')
    if (given.length === expected.length && timingSafeEqual(given, expected)) return { ok: true }
  }
  return { ok: false, reason: 'bad_signature' }
}

export const EMAIL_EVENT_TYPES = ['email.sent', 'email.delivered', 'email.delivery_delayed', 'email.bounced', 'email.suppressed', 'email.failed', 'email.complained'] as const

export type ParsedEvent = { type: string; messageId: string; occurredAt: string; bounceType: string | null; bounceSubtype: string | null }
/** Only what the delivery history needs: type, provider message id, time and the bounce class. Addresses, subjects and message text are NOT kept. Unknown/other events (opened, clicked, ...) are ignored. */
export function parseResendEvent(rawBody: string): ParsedEvent | 'ignored' | null {
  let j: unknown
  try { j = JSON.parse(rawBody) } catch { return null }
  if (!j || typeof j !== 'object') return null
  const o = j as { type?: unknown; created_at?: unknown; data?: { email_id?: unknown; created_at?: unknown; bounce?: { type?: unknown; subType?: unknown } } }
  if (typeof o.type !== 'string') return null
  if (!(EMAIL_EVENT_TYPES as readonly string[]).includes(o.type)) return 'ignored'
  const id = o.data?.email_id
  if (typeof id !== 'string' || id.length < 1 || id.length > 200) return null
  const t = typeof o.created_at === 'string' ? Date.parse(o.created_at) : NaN
  const clean = (v: unknown, n: number) => typeof v === 'string' ? v.replace(/[^\w .-]/g, '').slice(0, n) || null : null
  return { type: o.type, messageId: id, occurredAt: new Date(Number.isFinite(t) ? t : Date.now()).toISOString(), bounceType: clean(o.data?.bounce?.type, 40), bounceSubtype: clean(o.data?.bounce?.subType, 60) }
}
