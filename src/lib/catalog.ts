// Catalog (/listings) query parameters. Pure helpers so the rules can be tested
// without a database: anything malformed is rejected (the page answers 404),
// and only real listing columns are filterable.

export const CATALOG_PATH = '/listings'
export const CATALOG_PAGE_SIZE = 24

export const CATALOG_SORTS = {
  newest: 'Най-нови',
  'price-asc': 'Цена: възходяща',
  'price-desc': 'Цена: низходяща',
  popular: 'Най-разглеждани',
} as const
export type CatalogSort = keyof typeof CATALOG_SORTS

export const CATALOG_CONDITIONS = { new: 'Ново', used: 'Използвано', refurbished: 'Обновено' } as const
export type CatalogCondition = keyof typeof CATALOG_CONDITIONS

const MATERIALS = ['pla', 'petg', 'abs', 'tpu', 'asa', 'nylon', 'resin', 'wood_fill', 'carbon_fiber', 'metal_powder'] as const

export interface CatalogFilters {
  q?: string
  category?: string
  sub?: string
  material?: string
  city?: string
  condition?: CatalogCondition
  min?: number
  max?: number
  sort?: CatalogSort
}

export type RawParams = Record<string, string | string[] | undefined>

const KEYS = ['q', 'category', 'sub', 'material', 'city', 'condition', 'min', 'max', 'sort', 'page'] as const
const SLUG = /^[a-z0-9-]{1,80}$/
const PRICE = /^\d{1,6}(?:[.,]\d{1,2})?$/

function price(value: string | undefined): number | undefined | null {
  if (value === undefined || value === '') return undefined
  if (!PRICE.test(value)) return null
  return Number(value.replace(',', '.'))
}

/**
 * Validates the catalog query. Returns null for anything the catalog cannot
 * answer honestly (unknown keys are ignored, repeated or malformed values are not).
 * Empty form fields (`min=`) count as "not set" so a plain GET form works.
 */
export function parseCatalogParams(raw: RawParams): CatalogFilters | null {
  const values: Partial<Record<(typeof KEYS)[number], string>> = {}
  for (const key of KEYS) {
    const value = raw[key]
    if (value === undefined) continue
    if (typeof value !== 'string') return null
    values[key] = value.trim()
  }

  const filters: CatalogFilters = {}
  if (values.q) filters.q = values.q.slice(0, 120)
  for (const key of ['category', 'sub', 'city'] as const) {
    const value = values[key]
    if (!value) continue
    if (!SLUG.test(value)) return null
    filters[key] = value
  }
  if (values.material) {
    if (!(MATERIALS as readonly string[]).includes(values.material)) return null
    filters.material = values.material
  }
  if (values.condition) {
    if (!(values.condition in CATALOG_CONDITIONS)) return null
    filters.condition = values.condition as CatalogCondition
  }
  if (values.sort) {
    if (!(values.sort in CATALOG_SORTS)) return null
    filters.sort = values.sort as CatalogSort
  }
  const min = price(values.min)
  const max = price(values.max)
  if (min === null || max === null) return null
  if (min !== undefined) filters.min = min
  if (max !== undefined) filters.max = max
  if (min !== undefined && max !== undefined && min > max) {
    filters.min = max
    filters.max = min
  }
  return filters
}

/** True when the view is anything other than the plain, paginated catalog. */
export function isFilteredCatalog(filters: CatalogFilters): boolean {
  return Object.values(filters).some(value => value !== undefined)
}

/** Builds a catalog URL with a stable parameter order. */
export function catalogUrl(filters: CatalogFilters, page = 1, path = CATALOG_PATH): string {
  const query = new URLSearchParams()
  const order: (keyof CatalogFilters)[] = ['q', 'category', 'sub', 'material', 'city', 'condition', 'min', 'max', 'sort']
  for (const key of order) {
    const value = filters[key]
    if (value !== undefined && value !== '') query.set(key, String(value))
  }
  if (page > 1) query.set('page', String(page))
  return query.size ? `${path}?${query}` : path
}

/**
 * The catalog used to live on the home page (/?page=2, /?q=…, /?category=…).
 * Those addresses now redirect permanently to the same view of /listings, so
 * links and search signals carry over. Returns null when no redirect is needed.
 */
/** Items per page of the catalog while it lived on the home page (before 005B). */
export const LEGACY_HOME_PAGE_SIZE = 15

/**
 * Old links such as /?category=undefined or /?category=13 (a numeric id from a former schema) carry no usable
 * category. They are answered with a plain 404 instead of a redirect to a view that would 404 anyway (an avoidable
 * chain), and are never redirected to unrelated content.
 */
export function hasMalformedLegacyCategory(raw: RawParams): boolean {
  return (['category', 'sub'] as const).some(key => {
    const value = raw[key]
    const items = Array.isArray(value) ? value : value === undefined ? [] : [value]
    return items.some(item => item === '' || /^(undefined|null|nan|\d+)$/i.test(item))
  })
}

export function legacyHomeCatalogTarget(raw: RawParams): string | null {
  const keys = ['q', 'category', 'sub', 'page', 'tab'] as const
  if (!keys.some(key => raw[key] !== undefined)) return null
  if (raw.tab === 'stores') return '/stores'
  const query = new URLSearchParams()
  for (const key of ['q', 'category', 'sub', 'page'] as const) {
    const value = raw[key]
    if (typeof value === 'string') query.set(key, value)
    else if (Array.isArray(value)) value.forEach(item => query.append(key, item))
  }
  if (raw.tab !== undefined && raw.tab !== 'listings') query.set('tab', String(raw.tab))
  // The old home catalog showed 15 items per page, /listings shows CATALOG_PAGE_SIZE. Old page N starts at item
  // (N-1)*15+1, so it redirects to the new page that contains that item (otherwise old pages near the end would 404).
  const oldPage = query.getAll('page').length === 1 && /^[1-9]\d{0,5}$/.test(query.get('page') ?? '') ? Number(query.get('page')) : null
  if (oldPage !== null) query.set('page', String(Math.ceil(((oldPage - 1) * LEGACY_HOME_PAGE_SIZE + 1) / CATALOG_PAGE_SIZE)))
  if (query.get('page') === '1') query.delete('page')
  return query.size ? `${CATALOG_PATH}?${query}` : CATALOG_PATH
}
