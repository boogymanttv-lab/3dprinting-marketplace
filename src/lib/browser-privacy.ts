export const BROWSER_PRIVACY_COOKIE = 'printingbg_privacy_v1'
export const BROWSER_PRIVACY_EVENT = '3dprintingbg:browser-privacy'
export const RECENTLY_VIEWED_KEY = 'recently-viewed-listings'

export function optionalCookieAllowed(purpose: 'functional' | 'advertising', cookie = '') {
  const match = cookie.split(';').map(part => part.trim()).find(part => part.startsWith(BROWSER_PRIVACY_COOKIE + '='))
  const value = match?.slice(BROWSER_PRIVACY_COOKIE.length + 1)
  return /^[01]{2}$/.test(value ?? '') && value?.[purpose === 'functional' ? 0 : 1] === '1'
}

export function browserCookieAllowed(purpose: 'functional' | 'advertising') {
  return typeof document !== 'undefined' && optionalCookieAllowed(purpose, document.cookie)
}

export function saveBrowserPrivacy(functional: boolean, advertising: boolean) {
  const secure = location.protocol === 'https:' ? '; Secure' : ''
  document.cookie = `${BROWSER_PRIVACY_COOKIE}=${Number(functional)}${Number(advertising)}; Path=/; Max-Age=15552000; SameSite=Lax${secure}`
  if (!functional) {
    document.cookie = 'dash_area=; Path=/; Max-Age=0; SameSite=Lax'
    try { localStorage.removeItem(RECENTLY_VIEWED_KEY) } catch { /* Storage is unavailable. */ }
  }
  if (!advertising) {
    try {
      for (let index = sessionStorage.length - 1; index >= 0; index--) {
        const key = sessionStorage.key(index)
        if (key?.startsWith('ad:imp:')) sessionStorage.removeItem(key)
      }
    } catch { /* Storage is unavailable. */ }
  }
  window.dispatchEvent(new Event(BROWSER_PRIVACY_EVENT))
}
