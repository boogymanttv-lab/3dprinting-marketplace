/**
 * Accepts only same-site absolute paths ("/dashboard/listings/new?x=1"). Anything that could leave the site
 * (protocol-relative "//host", "/\\host", "https://…", "javascript:", control characters) falls back.
 */
export function safeInternalPath(raw: string | null | undefined, fallback = '/'): string {
  if (!raw || typeof raw !== 'string') return fallback
  if (raw.length > 300) return fallback
  if (!raw.startsWith('/') || raw.startsWith('//') || raw.includes('\\')) return fallback
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(raw)) return fallback
  try {
    const url = new URL(raw, 'https://internal.invalid')
    if (url.origin !== 'https://internal.invalid') return fallback
    return url.pathname + url.search + url.hash
  } catch {
    return fallback
  }
}

/** The destination every "new listing" entry point uses. */
export const NEW_LISTING_PATH = '/dashboard/listings/new'

export function newListingHref(state: { signedIn: boolean; hasShop: boolean }): string {
  if (!state.signedIn) return `/login?redirectTo=${encodeURIComponent(NEW_LISTING_PATH)}`
  if (!state.hasShop) return `/open-shop?plan=free&next=${encodeURIComponent(NEW_LISTING_PATH)}`
  return NEW_LISTING_PATH
}
