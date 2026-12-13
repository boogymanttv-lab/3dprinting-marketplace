export function catalogPage(value: unknown): number | null {
  if (value === undefined) return 1
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value)) return null
  const page = Number(value)
  return Number.isSafeInteger(page) ? page : null
}

export function catalogHref(path: string, filters: Record<string, string | undefined>, page = 1): string {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(filters)) {
    if (value) query.set(key, value)
  }
  if (page > 1) query.set('page', String(page))
  return query.size ? `${path}?${query}` : path
}

export function categoryScope<T extends { id: string; slug: string; parent_id?: string | null }>(
  categories: T[], parent: T, sub: unknown,
): T[] | null {
  const children = categories.filter(category => category.parent_id === parent.id)
  if (sub === undefined) return [parent, ...children]
  const child = children.find(category => category.slug === sub)
  return child ? [child] : null
}

export function isPublicId(id: string): boolean {
  return /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id)
}

export function metaDescription(text: string, limit = 155): string {
  const normalized = text.trim().replace(/\s+/g, ' ')
  if (normalized.length <= limit) return normalized
  const excerpt = normalized.slice(0, limit - 1)
  return `${(excerpt.includes(' ') ? excerpt.replace(/\s+\S*$/, '') : excerpt).trimEnd()}…`
}
