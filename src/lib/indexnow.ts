import { after } from 'next/server'

// The key file is public ownership verification, not an API secret.
export const INDEXNOW_ORIGIN = 'https://www.3dprintingbg.com'
const KEY = '61ddc33f7e56330fc0930120c7e56cb0'
const recent = new Map<string, number>()
const TTL = 60_000

export function indexableUrl(path: string): string | null {
  if (!/^\/(?:listings\/[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}|(?:stores|category|blog)\/[a-z0-9][a-z0-9-]*)$/.test(path)) return null
  return new URL(path, INDEXNOW_ORIGIN).href
}

export async function pingIndexNow(paths: string[], send: typeof fetch = fetch): Promise<void> {
  const now = Date.now()
  for (const [url, time] of recent) if (now - time > TTL) recent.delete(url)
  const urls = [...new Set(paths.map(indexableUrl).filter((url): url is string => !!url))]
    .filter(url => !recent.has(url)).slice(0, 100)
  if (!urls.length) return
  // A bounded per-instance throttle; IndexNow also enforces its own rate limits.
  if (recent.size + urls.length > 2000) recent.clear()
  for (const url of urls) recent.set(url, now)
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await send('https://api.indexnow.org/indexnow', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
        body: JSON.stringify({ host: 'www.3dprintingbg.com', key: KEY,
          keyLocation: `${INDEXNOW_ORIGIN}/${KEY}.txt`, urlList: urls }),
        signal: AbortSignal.timeout(4000),
      })
      if (response.ok) return
      if (response.status !== 429 && response.status < 500) {
        console.warn('[indexnow] rejected', response.status)
        break
      }
    } catch { /* transient network failure */ }
    if (attempt === 0) await new Promise(resolve => setTimeout(resolve, 750))
  }
  for (const url of urls) recent.delete(url)
  console.warn('[indexnow] notification not accepted')
}

// Call only after an authorized write, with paths derived from trusted records.
export function notifyIndexNow(paths: string[]) {
  if (process.env.VERCEL_ENV === 'production' && paths.length) after(() => pingIndexNow(paths))
}
