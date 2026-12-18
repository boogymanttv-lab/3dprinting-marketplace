import Link from 'next/link'
import { ArrowRight, Box, Factory, PencilRuler, Search, ShoppingBag } from 'lucide-react'
import { Container } from '@/components/ui/Layout'
import { SearchBar } from '@/components/search/SearchBar'

type HeroCategory = { id: string; name: string; slug: string }

const PATHS = [
  { href: '/listings', icon: ShoppingBag, title: 'Готови изделия', text: 'Продукти и материали от магазини' },
  { href: '/stores?type=makers', icon: Factory, title: 'Производители', text: 'Намери партньор за своя проект' },
  { href: '/requests/new', icon: PencilRuler, title: 'Индивидуална изработка', text: 'Опиши проекта и получи оферти' },
  { href: '/studio', icon: Box, title: '3D Studio', text: 'Подготви и прегледай 3D модел' },
]

export function HomeHero({ categories, shopCount, cityCount }: { categories: HeroCategory[]; shopCount: number; cityCount: number }) {
  return (
    <section aria-labelledby="hero-title" className="border-b border-line bg-white">
      <Container className="py-9 sm:py-12 lg:py-14">
        <div className="grid gap-7 lg:grid-cols-[1.05fr_0.95fr] lg:items-end lg:gap-16">
          <div>
            <p className="eyebrow mb-3">3DPrintingBG · България</p>
            <h1 id="hero-title" className="max-w-2xl text-[36px] leading-[1.12] font-semibold tracking-[-0.035em] text-ink sm:text-[44px] lg:text-[48px]">
              3D изделия и производство по поръчка
            </h1>
            <p className="mt-4 max-w-xl text-base leading-relaxed text-muted sm:text-lg">
              Купи готово изделие, намери производител или подготви собствен проект за 3D печат.
            </p>
            {(shopCount > 0 || cityCount > 0) && (
              <p className="mt-4 text-sm text-muted">
                {shopCount > 0 && <span><strong className="font-semibold text-ink">{shopCount}</strong> активни магазина</span>}
                {shopCount > 0 && cityCount > 0 && <span aria-hidden="true"> · </span>}
                {cityCount > 0 && <span><strong className="font-semibold text-ink">{cityCount}</strong> града</span>}
              </p>
            )}
          </div>
          <div className="min-w-0">
            <p className="mb-2 flex items-center gap-2 text-sm font-medium text-ink"><Search size={16} className="text-gold" aria-hidden="true" /> Търсене в каталога</p>
            <SearchBar size="lg" />
            {categories.length > 0 && <ul className="mt-3 flex flex-wrap gap-2" aria-label="Популярни категории">
              {categories.map(category => <li key={category.id}><Link href={`/category/${category.slug}`} className="inline-flex min-h-9 items-center rounded-md border border-line px-3 text-sm text-muted hover:border-line-strong hover:text-ink">{category.name}</Link></li>)}
            </ul>}
          </div>
        </div>
        <ul className="mt-8 grid gap-px overflow-hidden rounded-xl border border-line bg-line sm:grid-cols-2 lg:grid-cols-4" aria-label="Избери начин за работа">
          {PATHS.map(({ href, icon: Icon, title, text }) => <li key={href} className="bg-white">
            <Link href={href} className="group flex h-full items-start gap-3 p-4 transition-colors hover:bg-subtle sm:p-5">
              <Icon size={21} strokeWidth={1.7} className="mt-0.5 shrink-0 text-gold" aria-hidden="true" />
              <span className="min-w-0 flex-1"><span className="block font-semibold text-ink">{title}</span><span className="mt-1 block text-sm leading-relaxed text-muted">{text}</span></span>
              <ArrowRight size={15} className="mt-1 shrink-0 text-muted group-hover:text-ink" aria-hidden="true" />
            </Link>
          </li>)}
        </ul>
        <p className="mt-4 text-sm text-muted">Произвеждаш 3D изделия? <Link href="/plans" className="font-semibold text-ink underline underline-offset-4">Отвори магазин</Link></p>
      </Container>
    </section>
  )
}
