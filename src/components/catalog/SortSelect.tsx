'use client'

import { useRouter } from 'next/navigation'
import { CATALOG_SORTS, catalogUrl, type CatalogFilters, type CatalogSort } from '@/lib/catalog'

/** Sort order. Changes navigate straight away; without JavaScript the form's button submits it. */
export function SortSelect({ filters }: { filters: CatalogFilters }) {
  const router = useRouter()
  return (
    <form method="get" action="/listings" className="flex items-center gap-2">
      {Object.entries({ ...filters, sort: undefined }).map(([key, value]) =>
        value === undefined ? null : <input key={key} type="hidden" name={key} value={String(value)} />)}
      <label htmlFor="catalog-sort" className="sr-only text-sm whitespace-nowrap text-muted sm:not-sr-only">Подреди по</label>
      <select id="catalog-sort" name="sort" defaultValue={filters.sort ?? ''}
        onChange={event => router.push(catalogUrl({ ...filters, sort: (event.target.value || undefined) as CatalogSort | undefined }))}
        className="h-10 max-w-[11rem] rounded-lg border border-line-strong bg-white pr-8 pl-3 text-sm text-ink hover:border-ink/40 focus:border-ink focus:ring-4 focus:ring-gold/15 focus:outline-none">
        <option value="">Препоръчани</option>
        {Object.entries(CATALOG_SORTS).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
      </select>
      <noscript><button type="submit" className="h-10 rounded-lg border border-line-strong px-3 text-sm">OK</button></noscript>
    </form>
  )
}
