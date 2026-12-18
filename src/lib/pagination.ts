export const DIRECTORY_PAGE_SIZE = 24
export function directoryPage(raw: unknown): number | null {
  if (raw === undefined) return 1
  if (typeof raw !== 'string' || !/^[1-9]\d{0,3}$/.test(raw)) return null
  return Number(raw)
}
export function directoryUrl(path: string, params: Record<string, string | undefined>, page: number): string {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) if (key !== 'page' && value) query.set(key, value)
  if (page > 1) query.set('page', String(page))
  return query.size ? path + '?' + query.toString() : path
}
