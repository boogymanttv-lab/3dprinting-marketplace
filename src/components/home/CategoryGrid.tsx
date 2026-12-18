import Link from 'next/link'
import Image from 'next/image'
import { ArrowRight, LayoutGrid } from 'lucide-react'
import type { Category } from '@/types'

function categoryImage(name: string): string | null {
  const n = name.toLowerCase()
  if (n.includes('принтер')) return 'printer'
  if (n.includes('филамент') || n.includes('материал')) return 'filament'
  if (n.includes('смола') || n.includes('resin')) return 'resin'
  if (n.includes('изделия') || n.includes('принтиран')) return 'lattice'
  if (n.includes('аксесоар')) return 'accessories'
  if (n.includes('части') || n.includes('компонент')) return 'gear'
  if (n.includes('сканир')) return 'scanner'
  if (n.includes('модел')) return 'model'
  return null
}

export function CategoryGrid({ parents, subcategories, limit }: { parents: Category[]; subcategories: Category[]; limit?: number }) {
  if (!parents.length) return null
  return (
    <section aria-label="Категории" className="storefront-categories">
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6 lg:gap-3">
        {parents.slice(0, limit ?? parents.length).map(category => {
          const image = categoryImage(category.name)
          const subs = subcategories.filter(child => child.parent_id === category.id).slice(0, 2)
          return <li key={category.id}>
            <Link href={`/category/${category.slug}`} className="storefront-category group flex h-full min-h-[88px] items-center gap-2 rounded-xl p-2 transition-colors hover:border-gold sm:gap-3 sm:p-2.5">
              <span className="relative flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-lg sm:size-[66px]">
                {image ? <Image src={`/marketplace/${image}.webp`} alt="" fill unoptimized sizes="66px" className="object-cover" /> : <LayoutGrid size={24} className="text-gold" aria-hidden="true" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] leading-tight font-bold text-ink">{category.name}</span>
                {subs.length > 0 && <span className="mt-1 block truncate text-[12px] text-muted">{subs.map(s => s.name).join(' · ')}</span>}
              </span>
              <ArrowRight size={14} className="shrink-0 self-end text-muted group-hover:text-gold" aria-hidden="true" />
            </Link>
          </li>
        })}
      </ul>
    </section>
  )
}
