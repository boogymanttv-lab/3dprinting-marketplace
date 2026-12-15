'use client'

import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import type { Category } from '@/types'
import { Suspense } from 'react'

interface CategoryBarProps {
  categories: Category[]
  subCategories: Category[]
  activeCategory?: string
  activeSub?: string
}

function CategoryBarInner({ categories, subCategories, activeCategory, activeSub }: CategoryBarProps) {
  const searchParams = useSearchParams()
  const q = searchParams.get('q') ?? ''

  const activeCat = categories.find(c => c.slug === activeCategory)
  const visibleSubs = activeCat
    ? subCategories.filter(s => s.parent_id === activeCat.id)
    : []

  const chip = 'inline-flex h-9 shrink-0 items-center whitespace-nowrap rounded-full border px-4 text-[13px] font-medium transition-colors'
  const chipState = (active: boolean) => active
    ? 'border-ink bg-ink text-white'
    : 'border-line-strong bg-white text-ink hover:border-ink'
  const sub = 'inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-md border px-3 text-[12px] font-medium transition-colors'
  const subState = (active: boolean) => active
    ? 'border-ink bg-sand text-ink'
    : 'border-line bg-white text-muted hover:border-line-strong hover:text-ink'

  return (
    <nav aria-label="Категории" className="w-full">
      <ul className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0" style={{ scrollbarWidth: 'none' }}>
        <li>
          <Link href={q ? `/listings?q=${encodeURIComponent(q)}` : '/listings'} className={`${chip} ${chipState(!activeCategory)}`}
            aria-current={!activeCategory ? 'page' : undefined}>
            Всички
          </Link>
        </li>
        {categories.map(cat => (
          <li key={cat.id}>
            <Link href={`/category/${cat.slug}`} className={`${chip} ${chipState(activeCategory === cat.slug)}`}
              aria-current={activeCategory === cat.slug ? 'page' : undefined}>
              {cat.name}
            </Link>
          </li>
        ))}
      </ul>

      {visibleSubs.length > 0 && (
        <ul className="mt-3 flex flex-wrap gap-2">
          <li>
            <Link href={`/category/${activeCategory}`} className={`${sub} ${subState(!activeSub)}`}>Всички</Link>
          </li>
          {visibleSubs.map(s => (
            <li key={s.id}>
              <Link href={`/category/${activeCategory}?sub=${s.slug}`} className={`${sub} ${subState(activeSub === s.slug)}`}>
                {s.name}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </nav>
  )
}

export function CategoryBar(props: CategoryBarProps) {
  return (
    <Suspense>
      <CategoryBarInner {...props} />
    </Suspense>
  )
}
