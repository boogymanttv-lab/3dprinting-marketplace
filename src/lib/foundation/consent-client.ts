const BROWSER_TEXT_VERSION = '2026-12-v2'

const VISITOR_KEY = '3dprintingbg:visitor'

function visitorId(): string | null {
  try {
    let id = localStorage.getItem(VISITOR_KEY)
    if (!id || !/^[A-Za-z0-9_-]{16,64}$/.test(id)) {
      id = crypto.randomUUID().replace(/-/g, '')
      localStorage.setItem(VISITOR_KEY, id)
    }
    return id
  } catch { return null }
}

/** Fire-and-forget register entry. Refusals and withdrawals are recorded exactly like grants; a failure never changes the visitor's choice. */
export function reportAnalyticsConsent(previous: 'granted' | 'denied' | null, choice: 'granted' | 'denied') {
  const id = visitorId()
  if (!id) return
  const decision = choice === 'denied' && previous === 'granted' ? 'withdrawn' : choice
  void fetch('/api/consent', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, keepalive: true,
    body: JSON.stringify({ visitorId: id, purposes: ['analytics'], decision, textVersion: BROWSER_TEXT_VERSION, source: previous ? 'settings' : 'banner' }),
  }).catch(() => {})
}

export function reportOptionalConsent(purpose: 'advertising' | 'personalization', previous: boolean, choice: boolean, saved: boolean) {
  const id = visitorId()
  if (!id || (saved && previous === choice)) return
  const decision = choice ? 'granted' : previous ? 'withdrawn' : 'denied'
  void fetch('/api/consent', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, keepalive: true,
    body: JSON.stringify({ visitorId: id, purposes: [purpose], decision, textVersion: BROWSER_TEXT_VERSION, source: saved ? 'settings' : 'banner' }),
  }).catch(() => {})
}
