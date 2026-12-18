import Link from 'next/link'
import { MATERIAL_LABELS, type Category, type MaterialType } from '@/types'
import { CATALOG_CONDITIONS, catalogUrl, type CatalogFilters as Filters, type CatalogCondition } from '@/lib/catalog'
import { cn } from '@/lib/utils'

export interface CatalogFacets {
  materials: MaterialType[]
  cities: { slug: string; name: string }[]
  conditions: CatalogCondition[]
  maxPrice: number | null
}

const label = 'mb-1.5 block text-[13px] font-medium text-ink'
const control =
  'h-11 w-full rounded-lg border border-line-strong bg-white px-3 text-[15px] text-ink transition-[border-color,box-shadow] ' +
  'hover:border-ink/40 focus:border-ink focus:outline-none focus:ring-4 focus:ring-gold/15'

/**
 * Plain GET form, so filters work without JavaScript and every result has a shareable URL.
 * Only facets that exist in the live catalog are offered; an empty facet is not rendered.
 */
export function CatalogFilterForm({ idPrefix, filters, facets, categories, subcategories }: {
  idPrefix: string
  filters: Filters
  facets: CatalogFacets
  categories: Category[]
  subcategories: Category[]
}) {
  const id = (name: string) => `${idPrefix}-${name}`
  const parent = categories.find(category => category.slug === filters.category)
  const subs = parent ? subcategories.filter(sub => sub.parent_id === parent.id) : []
  const subChip = (active: boolean) => cn(
    'inline-flex h-8 items-center rounded-md border px-3 text-[12px] font-medium transition-colors',
    active ? 'border-gold bg-gold-soft text-gold' : 'border-line bg-white text-muted hover:border-line-strong hover:text-ink',
  )

  return (
    <form method="get" action="/listings" className="space-y-5" aria-label="Филтри на каталога">
      {filters.q && <input type="hidden" name="q" value={filters.q} />}
      {filters.sort && <input type="hidden" name="sort" value={filters.sort} />}
      {filters.sub && <input type="hidden" name="sub" value={filters.sub} />}

      <div>
        <label htmlFor={id('category')} className={label}>Категория</label>
        <select id={id('category')} name="category" defaultValue={filters.category ?? ''} className={control}>
          <option value="">Всички категории</option>
          {categories.map(category => <option key={category.id} value={category.slug}>{category.name}</option>)}
        </select>
        {subs.length > 0 && (
          <ul className="mt-2.5 flex flex-wrap gap-1.5" aria-label={`Подкатегории в ${parent?.name}`}>
            <li><Link href={catalogUrl({ ...filters, sub: undefined })} className={subChip(!filters.sub)}>Всички</Link></li>
            {subs.map(sub => (
              <li key={sub.id}>
                <Link href={catalogUrl({ ...filters, sub: sub.slug })} className={subChip(filters.sub === sub.slug)}
                  aria-current={filters.sub === sub.slug ? 'true' : undefined}>
                  {sub.name}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>

      <fieldset>
        <legend className={label}>Цена (€)</legend>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label htmlFor={id('min')} className="sr-only">Минимална цена</label>
            <input id={id('min')} name="min" type="number" inputMode="decimal" min={0} step="0.01" placeholder="От"
              defaultValue={filters.min ?? ''} className={control} />
          </div>
          <div>
            <label htmlFor={id('max')} className="sr-only">Максимална цена</label>
            <input id={id('max')} name="max" type="number" inputMode="decimal" min={0} step="0.01"
              placeholder={facets.maxPrice ? `До ${Math.ceil(facets.maxPrice)}` : 'До'}
              defaultValue={filters.max ?? ''} className={control} />
          </div>
        </div>
      </fieldset>

      {facets.materials.length > 0 && (
        <div>
          <label htmlFor={id('material')} className={label}>Материал</label>
          <select id={id('material')} name="material" defaultValue={filters.material ?? ''} className={control}>
            <option value="">Всички материали</option>
            {facets.materials.map(material => <option key={material} value={material}>{MATERIAL_LABELS[material]}</option>)}
          </select>
        </div>
      )}

      {facets.cities.length > 0 && (
        <div>
          <label htmlFor={id('city')} className={label}>Град</label>
          <select id={id('city')} name="city" defaultValue={filters.city ?? ''} className={control}>
            <option value="">Цяла България</option>
            {facets.cities.map(city => <option key={city.slug} value={city.slug}>{city.name}</option>)}
          </select>
        </div>
      )}

      {facets.conditions.length > 1 && (
        <div>
          <label htmlFor={id('condition')} className={label}>Състояние</label>
          <select id={id('condition')} name="condition" defaultValue={filters.condition ?? ''} className={control}>
            <option value="">Всички</option>
            {facets.conditions.map(condition => <option key={condition} value={condition}>{CATALOG_CONDITIONS[condition]}</option>)}
          </select>
        </div>
      )}

      <div className="flex flex-col gap-2 pt-1">
        <button type="submit" className="inline-flex h-11 items-center justify-center rounded-lg bg-gold px-4 text-sm font-semibold text-white transition-colors hover:bg-gold-hover">
          Покажи резултатите
        </button>
        <Link href={catalogUrl({ q: filters.q })}
          className="inline-flex h-10 items-center justify-center rounded-lg text-sm font-medium text-muted transition-colors hover:text-ink">
          Изчисти филтрите
        </Link>
      </div>
    </form>
  )
}
