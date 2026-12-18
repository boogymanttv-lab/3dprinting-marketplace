import Link from 'next/link'
import { directoryUrl, DIRECTORY_PAGE_SIZE } from '@/lib/pagination'

export function DirectoryPagination({ path, params, page, count }: {
  path: string; params: Record<string, string | undefined>; page: number; count: number
}) {
  const pages = Math.ceil(count / DIRECTORY_PAGE_SIZE)
  if (pages <= 1) return null
  return <nav aria-label="Страници" className="mt-8 flex items-center justify-between gap-4 text-sm">
    {page > 1 ? <Link className="underline" href={directoryUrl(path, params, page-1)}>Предишна</Link> : <span />}
    <span>Страница {page} от {pages}</span>
    {page < pages ? <Link className="underline" href={directoryUrl(path, params, page+1)}>Следваща</Link> : <span />}
  </nav>
}
