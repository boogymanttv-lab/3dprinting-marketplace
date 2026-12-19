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

export function shopMetaDescription(name: string, description?: string | null, city?: string | null): string {
  const detail = (description ?? '').trim().replace(/\s+/g, ' ')
  const identity = `${name}${city ? `, ${city}` : ''}`
  if (detail.length >= 120) return metaDescription(detail.toLowerCase().includes(name.toLowerCase()) ? detail : `${identity} — ${detail}`)
  const intro = detail ? `${identity} — ${detail.replace(/[.!?…]+$/, '')}.` : `${identity} е магазин в 3DPrintingBG.`
  return metaDescription(`${intro} Разгледай публичния профил и актуалните обяви на магазина в платформата.`)
}

export function editorialDescription(title: string, excerpt?: string | null): string {
  const text = (excerpt ?? '').trim().replace(/\s+/g, ' ')
  return metaDescription(text.length >= 120 ? text : `${title}. ${text} Прочети материала в блога на 3DPrintingBG.`)
}
