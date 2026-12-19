import { reportAnalyticsConsent } from '@/lib/foundation/consent-client'
export const GA4_ID = process.env.NEXT_PUBLIC_GA4_MEASUREMENT_ID?.trim() ?? ''
// The linked Google container may enable automatic collection independently of the website.
export const analyticsEnabled = /^G-[A-Z0-9]{6,20}$/.test(GA4_ID) && process.env.NEXT_PUBLIC_GA4_STREAM_VERIFIED === 'true'

export type AnalyticsConsent = 'granted' | 'denied'

export const CONSENT_KEY = '3dprintingbg:analytics-consent:v1'
const CONSENT_EVENT = '3dprintingbg:analytics-consent'
export const PENDING_CHECKOUT = '3dprintingbg:ga4-pending-checkout'
export const REPORTED_CHECKOUTS = '3dprintingbg:ga4-reported-checkouts'
const COOKIE_PREFIX = 'printingbg'
const DAY = 24 * 60 * 60
const deniedConsent = {
  analytics_storage: 'denied',
  ad_storage: 'denied',
  ad_user_data: 'denied',
  ad_personalization: 'denied',
} as const

const publicPages: Readonly<Record<string, string>> = {
  '/': 'Начало',
  '/stores': 'Магазини',
  '/requests': 'Заявки',
  '/plans': 'Планове',
  '/blog': 'Блог',
  '/guides': 'Ръководства',
  '/faq': 'Въпроси',
  '/safety': 'Безопасност',
  '/terms': 'Общи условия',
  '/privacy': 'Поверителност',
  '/login': 'Вход',
  '/register': 'Регистрация',
  '/forgot-password': 'Възстановяване на парола',
  '/offline': 'Офлайн',
}

const publicDetails = [
  { pattern: /^\/listings\/[^/]+$/, path: '/listings/detail', title: 'Обява' },
  { pattern: /^\/category\/[^/]+$/, path: '/category/detail', title: 'Категория' },
  { pattern: /^\/grad\/[^/]+$/, path: '/grad/detail', title: 'Град' },
  { pattern: /^\/stores\/[^/]+$/, path: '/stores/detail', title: 'Магазин' },
  { pattern: /^\/guides\/[^/]+$/, path: '/guides/article', title: 'Ръководство' },
  { pattern: /^\/blog\/[^/]+$/, path: '/blog/article', title: 'Статия' },
  { pattern: /^\/requests\/(?!new$)[^/]+$/, path: '/requests/detail', title: 'Заявка' },
]

const filterKeys: Readonly<Record<string, readonly string[]>> = {
  '/': ['category', 'sub', 'q', 'tab', 'page'],
  '/category/detail': ['sub'],
  '/stores': ['q', 'city', 'sort', 'invoice'],
  '/requests': ['category', 'tab'],
}

type AnalyticsWindow = Window & {
  dataLayer?: IArguments[]
  gtag?: (...args: unknown[]) => void
}

function safePage(pathname: string, search: URLSearchParams) {
  const detail = publicDetails.find(({ pattern }) => pattern.test(pathname))
  const found = Object.hasOwn(publicPages, pathname)
  const isPublic = Boolean(found || detail)
  // The personal requests tab shares the public URL but isn't a public page.
  if (!isPublic || (pathname === '/requests' && search.get('tab') === 'mine')) {
    return { path: '/private', title: 'Приложение', isPublic: false }
  }
  return { path: detail?.path ?? pathname, title: detail?.title ?? publicPages[pathname], isPublic }
}

export type CatalogList = 'marketplace' | 'search_results' | 'category' | 'city' | 'store' | 'favorites' | 'recently_viewed' | 'similar_listings' | 'search_suggestions'

export type AnalyticsItem = { item_id: string; price?: number; quantity?: number; index?: number }
type Commerce = { items: AnalyticsItem[]; currency?: string; value?: number }
export type BeginCheckout = Commerce & { checkout_type: 'marketplace' | 'subscription' | 'credits' }
type Events = {
  sign_up: { method: 'email' }
  login: { method: 'email' }
  search: { search_term: '[redacted]'; search_area: 'listings' | 'stores'; results_count: number }
  view_item: Commerce
  view_item_list: { item_list_id: CatalogList; items: AnalyticsItem[] }
  select_item: { item_list_id: CatalogList; items: AnalyticsItem[] }
  shop_created: { method: 'free' | 'promo' | 'stripe' }
  listing_created: undefined
  contact_seller: { method: 'message' }
  quote_requested: undefined
  quote_submitted: undefined
  generate_lead: { lead_source: 'quote_request' }
  add_to_cart: Commerce
  begin_checkout: BeginCheckout
  purchase: Commerce & { currency: string; value: number; transaction_id: string }
  subscription_started: { billing_interval: 'monthly' | 'yearly' }
  store_followed: undefined
  search_saved: undefined
  public_link_shared: undefined
  referral_registered: undefined
  repeat_order_started: undefined
  quote_accepted: undefined
  ad_campaign_submitted: undefined
  manufacturing_capabilities_saved: undefined
}

let temporaryConsent: AnalyticsConsent | undefined
let appliedConsent: AnalyticsConsent | undefined
let tagStarted = false
let tagLoaded = false
let currentRouteKey: string | undefined
let currentLocation: string | undefined
let pageContext: { page_location: string; page_title: string; page_referrer: string } | undefined
const impressions = new Set<string>()

export function getAnalyticsConsent(): AnalyticsConsent | null {
  if (typeof window === 'undefined') return null
  if (temporaryConsent) return temporaryConsent
  try {
    const saved = localStorage.getItem(CONSENT_KEY)
    return saved === 'granted' || saved === 'denied' ? saved : null
  } catch {
    return null
  }
}

export function hasAnalyticsConsent() {
  return analyticsEnabled && getAnalyticsConsent() === 'granted'
}

export function subscribeToAnalyticsConsent(listener: () => void) {
  function onStorage(event: StorageEvent) {
    if (event.key === null || event.key === CONSENT_KEY) listener()
  }
  window.addEventListener(CONSENT_EVENT, listener)
  window.addEventListener('storage', onStorage)
  window.addEventListener('pageshow', listener)
  return () => {
    window.removeEventListener(CONSENT_EVENT, listener)
    window.removeEventListener('storage', onStorage)
    window.removeEventListener('pageshow', listener)
  }
}

export function saveAnalyticsConsent(choice: AnalyticsConsent) {
  const previous = getAnalyticsConsent()
  reportAnalyticsConsent(previous, choice)
  try {
    localStorage.setItem(CONSENT_KEY, choice)
    temporaryConsent = undefined
  } catch {
    temporaryConsent = choice
  }
  syncAnalytics()
  window.dispatchEvent(new Event(CONSENT_EVENT))
}

function removeAnalyticsCookies() {
  const cookieNames = new Set(document.cookie.split(';').map(cookie => cookie.split('=', 1)[0].trim()))
  const streamCookie = `_ga_${GA4_ID.slice(2)}`
  const namesToRemove = [`${COOKIE_PREFIX}_ga`, `${COOKIE_PREFIX}${streamCookie}`, streamCookie]
  // A migrated destination can use the default cookie names instead of our configured prefix.
  if (cookieNames.has(streamCookie)) namesToRemove.push('_ga')

  const { hostname } = window.location
  const domains = hostname.startsWith('www.') ? [hostname, hostname.slice(4)] : [hostname]
  for (const name of namesToRemove) {
    if (!cookieNames.has(name)) continue
    const expired = `${name}=; Path=/; Max-Age=0; SameSite=Lax`
    document.cookie = expired
    for (const domain of domains) document.cookie = `${expired}; Domain=${domain}`
  }
}

function tag(...args: unknown[]) {
  const browser = window as AnalyticsWindow
  browser.gtag?.(...args)
}

function configureTag() {
  tag('set', 'url_passthrough', false)
  tag('set', 'ads_data_redaction', true)
  tag('set', 'linker', { accept_incoming: false, decorate_forms: false, domains: [] })
  tag('set', pageContext)
  tag('config', GA4_ID, {
    send_page_view: false,
    allow_google_signals: false,
    allow_ad_personalization_signals: false,
    allow_enhanced_conversions: false,
    cookie_domain: 'none',
    cookie_prefix: COOKIE_PREFIX,
    cookie_expires: 180 * DAY,
    cookie_update: false,
    ...(process.env.NEXT_PUBLIC_GA4_DEBUG === 'true' ? { debug_mode: true } : {}),
  })
}

function startTag() {
  const browser = window as AnalyticsWindow
  const dataLayer = browser.dataLayer ??= []
  // Google uses the Arguments object to distinguish gtag commands from data layer events.
  // eslint-disable-next-line prefer-rest-params
  browser.gtag = function () { dataLayer.push(arguments) }
  tag('consent', 'default', deniedConsent)
  tag('consent', 'update', { ...deniedConsent, analytics_storage: 'granted' })
  tag('js', new Date())
  configureTag()
  const script = document.createElement('script')
  script.src = `https://www.googletagmanager.com/gtag/js?id=${GA4_ID}`
  script.async = true
  script.referrerPolicy = 'no-referrer'
  script.onload = () => { tagLoaded = true }
  document.head.appendChild(script)
  tagStarted = true
}

export function syncAnalytics({ forEvent = false } = {}) {
  if (!analyticsEnabled) return false
  const browser = window as AnalyticsWindow
  const disableKey = `ga-disable-${GA4_ID}`

  if (!hasAnalyticsConsent()) {
    Object.assign(browser, { [disableKey]: true })
    if (appliedConsent === 'granted') {
      // Drop unsent events if consent changes while the initial library request is in flight.
      if (tagStarted && !tagLoaded) {
        const queue = browser.dataLayer
        if (queue) {
          queue.splice(0, queue.length)
          tag('consent', 'default', deniedConsent)
        }
      }
      tag('consent', 'update', deniedConsent)
      currentRouteKey = undefined
      currentLocation = undefined
      impressions.clear()
    }
    if (appliedConsent !== 'denied') {
      removeAnalyticsCookies()
      try { sessionStorage.removeItem(PENDING_CHECKOUT) } catch { /* Storage is unavailable. */ }
      try { localStorage.removeItem(REPORTED_CHECKOUTS) } catch { /* Storage is unavailable. */ }
    }
    appliedConsent = 'denied'
    return false
  }

  const { pathname, search, origin } = browser.location
  const query = new URLSearchParams(search)
  const page = safePage(pathname, query)
  if (!tagStarted && !page.isPublic && !forEvent) return false

  // Filter values and dynamic path segments are only used to recognize navigation locally.
  const routeKey = JSON.stringify([pathname, ...(filterKeys[page.path] ?? []).map(key => {
    const value = query.get(key)
    if (key === 'page') return Math.max(1, parseInt(value ?? '', 10) || 1)
    if (key === 'tab') return value === 'stores' ? value : null
    return value || null
  })])
  const changed = currentRouteKey !== routeKey
  if (changed) {
    const pageLocation = `${origin}${page.path}`
    pageContext = {
      page_location: pageLocation,
      page_title: page.title,
      page_referrer: currentLocation ?? `${origin}/`,
    }
    currentRouteKey = routeKey
    currentLocation = pageLocation
    impressions.clear()
  }

  Object.assign(browser, { [disableKey]: false })
  if (!tagStarted) startTag()
  else if (appliedConsent !== 'granted') {
    tag('consent', 'update', { ...deniedConsent, analytics_storage: 'granted' })
    configureTag()
  } else if (changed) {
    tag('set', pageContext)
  }
  appliedConsent = 'granted'

  if (changed && page.isPublic) tag('event', 'page_view', { ...pageContext, send_to: GA4_ID })
  return true
}

export function trackAnalytics<Name extends keyof Events>(name: Name, params: Events[Name], impressionKey?: string) {
  if (!hasAnalyticsConsent() || !syncAnalytics({ forEvent: true })) return false
  if (impressionKey && impressions.has(impressionKey)) return false
  if (impressionKey) impressions.add(impressionKey)
  tag('event', name, { ...params, ...pageContext, send_to: GA4_ID })
  return true
}

const UUID = /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i

export function listingAnalyticsItem(id: string, price?: number, quantity?: number, index?: number): AnalyticsItem[] {
  if (!UUID.test(id)) return []
  return [{
    item_id: id,
    ...(typeof price === 'number' && Number.isFinite(price) && price >= 0 ? { price } : {}),
    ...(typeof quantity === 'number' && Number.isSafeInteger(quantity) && quantity > 0 ? { quantity } : {}),
    ...(typeof index === 'number' && Number.isSafeInteger(index) && index >= 0 ? { index } : {}),
  }]
}

export function trackCatalogSelection(list: CatalogList, id: string, index?: number) {
  const items = listingAnalyticsItem(id, undefined, undefined, index)
  if (items.length) trackAnalytics('select_item', { item_list_id: list, items })
}

export function analyticsMoney(currency: string, value: number) {
  if (!/^(BGN|EUR|USD)$/.test(currency) || !Number.isFinite(value) || value < 0) return {}
  return { currency, value: Math.round(value * 100) / 100 }
}
