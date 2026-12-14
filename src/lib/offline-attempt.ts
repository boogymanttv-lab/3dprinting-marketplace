const attempts = new Map<string, string>()

// Only the request digest and idempotency key are stored across retries.
export async function offlineAttempt(userId: string, order: object) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([userId, order])))
  const key = 'offline-order:' + Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
  let saved: string | null = null
  try { saved = sessionStorage.getItem(key) } catch { /* Storage may be blocked. */ }
  const attempt = saved ?? attempts.get(key) ?? crypto.randomUUID()
  attempts.set(key, attempt)
  try { sessionStorage.setItem(key, attempt) } catch { /* Keep the in-page key. */ }
  return { attempt, clear() {
    attempts.delete(key)
    try { sessionStorage.removeItem(key) } catch { /* Storage may be blocked. */ }
  } }
}
