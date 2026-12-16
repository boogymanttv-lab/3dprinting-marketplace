import Link from 'next/link'
import {
  ArrowRight, ArrowUpRight, Box, Cog, Disc3, Droplet, LayoutGrid, PencilRuler, Printer, Shapes, Wrench, type LucideIcon,
} from 'lucide-react'
import { Container, Section, SectionHeader } from '@/components/ui/Layout'
import { ButtonLink } from '@/components/ui/Button'
import type { Category } from '@/types'

// Icons by slug for the categories that exist today; anything new falls back to a neutral grid icon.
const ICONS: Record<string, LucideIcon> = {
  filament: Disc3,
  printers: Printer,
  models: Box,
  parts: Cog,
  resin: Droplet,
  'printed-items': Shapes,
  'printirati-izdeliq': Shapes,
  uslugi: PencilRuler,
  aksesoari: Wrench,
}

interface Props {
  parents: Category[]
  subcategories: Category[]
  /** Show only the first N categories (home page). */
  limit?: number
}

export function CategoryGrid({ parents, subcategories, limit }: Props) {
  if (parents.length === 0) return null

  return (
    <Section aria-labelledby="categories-title">
      <Container>
        <SectionHeader
          id="categories-title"
          eyebrow="Категории"
          title="Всичко за 3D печата на едно място"
          description="Готови изделия, принтери, материали и части от производители и магазини в България."
          action={
            <ButtonLink href="/listings" variant="secondary" trailing={<ArrowRight size={16} aria-hidden="true" />}>
              Целият каталог
            </ButtonLink>
          }
        />

        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 lg:gap-4">
          {parents.slice(0, limit ?? parents.length).map(category => {
            const Icon = ICONS[category.slug] ?? LayoutGrid
            const subs = subcategories.filter(child => child.parent_id === category.id).slice(0, 3)
            return (
              <li key={category.id}>
                <Link
                  href={`/category/${category.slug}`}
                  className="group flex h-full items-start gap-4 rounded-xl border border-line bg-white p-5 transition-[border-color,box-shadow] duration-200 hover:border-line-strong hover:shadow-raised"
                >
                  <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-lg bg-sand text-ink transition-colors group-hover:bg-ink group-hover:text-white">
                    <Icon size={20} strokeWidth={1.6} aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between gap-2">
                      <span className="text-base font-semibold text-ink">{category.name}</span>
                      <ArrowUpRight size={17} className="shrink-0 text-muted transition-colors group-hover:text-ink" aria-hidden="true" />
                    </span>
                    {subs.length > 0 && (
                      <span className="mt-1 block truncate text-sm text-muted">{subs.map(sub => sub.name).join(' · ')}</span>
                    )}
                  </span>
                </Link>
              </li>
            )
          })}
        </ul>
      </Container>
    </Section>
  )
}
