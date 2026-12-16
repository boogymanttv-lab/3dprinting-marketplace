export const CONSENT_PURPOSES = ['analytics', 'advertising', 'personalization', 'marketing_email'] as const
export type ConsentPurpose = (typeof CONSENT_PURPOSES)[number]
export const CONSENT_DECISIONS = ['granted', 'denied', 'withdrawn'] as const
export type ConsentDecision = (typeof CONSENT_DECISIONS)[number]
export const CONSENT_SOURCES = ['banner', 'settings', 'account'] as const
export type ConsentSource = (typeof CONSENT_SOURCES)[number]
/** Bump together with the banner/policy text; stored with every record. */
export const CONSENT_TEXT_VERSION = '2026-12-v1'

export interface ConsentInput {
  visitorId: string | null
  purposes: ConsentPurpose[]
  decision: ConsentDecision
  textVersion: string
  source: ConsentSource
}

const VISITOR = /^[A-Za-z0-9_-]{16,64}$/
const VERSION = /^[A-Za-z0-9._-]{1,40}$/

/** Validates an untrusted body. The visitor id is a random client id; no IP address or user agent is ever read. */
export function parseConsentInput(body: unknown): ConsentInput | null {
  if (!body || typeof body !== 'object') return null
  const b = body as Record<string, unknown>
  const purposes = Array.isArray(b.purposes) ? [...new Set(b.purposes)] : []
  if (purposes.length < 1 || purposes.length > 4 || !purposes.every(p => (CONSENT_PURPOSES as readonly unknown[]).includes(p))) return null
  if (!(CONSENT_DECISIONS as readonly unknown[]).includes(b.decision)) return null
  if (!(CONSENT_SOURCES as readonly unknown[]).includes(b.source)) return null
  if (typeof b.textVersion !== 'string' || !VERSION.test(b.textVersion)) return null
  const visitorId = b.visitorId == null ? null : typeof b.visitorId === 'string' && VISITOR.test(b.visitorId) ? b.visitorId : undefined
  if (visitorId === undefined) return null
  return { visitorId, purposes: purposes as ConsentPurpose[], decision: b.decision as ConsentDecision, textVersion: b.textVersion, source: b.source as ConsentSource }
}
