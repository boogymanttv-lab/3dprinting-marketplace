import Link from 'next/link'
import { ArrowRight, Check, PencilRuler, Search, ShoppingBag, Users } from 'lucide-react'
import { ButtonLink } from '@/components/ui/Button'
import { Container } from '@/components/ui/Layout'
import { SearchBar } from '@/components/search/SearchBar'

type HeroCategory = { id: string; name: string; slug: string }

const PATHS = [
  {
    href: '/requests/new',
    icon: PencilRuler,
    title: 'Заяви изработка',
    text: 'Опиши детайла, бюджета и срока. Производителите отговарят с оферти.',
  },
  {
    href: '/listings',
    icon: ShoppingBag,
    title: 'Купи готово изделие',
    text: 'Изделия, принтери, филамент и части от магазините в платформата.',
  },
  {
    href: '/stores?type=makers',
    icon: Users,
    title: 'Избери производител',
    text: 'Магазини, които изпълняват поръчки по твой модел или идея.',
  },
]

/**
 * Hero: the promise and the three real ways in. No illustration — the right column is a working
 * start panel (search, entry paths, live counts and categories from the database).
 */
export function HomeHero({ categories, shopCount, cityCount }: { categories: HeroCategory[]; shopCount: number; cityCount: number }) {
  return (
    <section aria-labelledby="hero-title" className="border-b border-line bg-white">
      <Container className="grid grid-cols-1 gap-10 py-12 md:py-16 lg:grid-cols-12 lg:items-center lg:gap-12 lg:py-20">
        <div className="lg:col-span-6">
          <p className="eyebrow mb-5">3D печат по поръчка · България</p>
          <h1 id="hero-title" className="text-[40px] leading-[1.05] font-semibold tracking-[-0.03em] text-ink sm:text-5xl lg:text-[56px]">
            От идея до готово изделие, отпечатано в&nbsp;3D.
          </h1>
          <p className="mt-6 max-w-xl text-lg leading-relaxed text-muted">
            Опиши какво ти трябва и получи оферти от производители с 3D принтери в цяла България.
            Или избери готово изделие от каталога.
          </p>

          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <ButtonLink href="/requests/new" variant="accent" size="lg" trailing={<ArrowRight size={17} aria-hidden="true" />}>
              Заяви изработка
            </ButtonLink>
            <ButtonLink href="/listings" variant="secondary" size="lg">
              Разгледай готови изделия
            </ButtonLink>
          </div>

          <ul className="mt-6 flex flex-wrap gap-x-5 gap-y-2 text-sm text-muted">
            {['Публикуването на заявка е безплатно', 'Сам избираш офертата', 'Наложен платеж или лично предаване'].map(item => (
              <li key={item} className="flex items-center gap-1.5">
                <Check size={15} className="text-gold" aria-hidden="true" />
                {item}
              </li>
            ))}
          </ul>

          {(shopCount > 0 || cityCount > 0) && (
            <dl className="mt-10 flex gap-10 border-t border-line pt-6">
              {shopCount > 0 && (
                <div>
                  <dt className="text-sm text-muted">Активни магазини</dt>
                  <dd className="mt-1 text-2xl font-semibold text-ink tabular-nums">{shopCount}</dd>
                </div>
              )}
              {cityCount > 0 && (
                <div>
                  <dt className="text-sm text-muted">Градове с магазини</dt>
                  <dd className="mt-1 text-2xl font-semibold text-ink tabular-nums">{cityCount}</dd>
                </div>
              )}
            </dl>
          )}
        </div>

        <div className="lg:col-span-6">
          <div className="rounded-xl border border-line bg-subtle p-5 sm:p-6">
            <p className="flex items-center gap-2 text-sm font-medium text-ink">
              <Search size={16} aria-hidden="true" className="text-gold" />
              Търсиш нещо конкретно?
            </p>
            <div className="mt-3"><SearchBar size="lg" /></div>

            {categories.length > 0 && (
              <ul className="mt-4 flex flex-wrap gap-2" aria-label="Категории">
                {categories.map(category => (
                  <li key={category.id}>
                    <Link
                      href={`/category/${category.slug}`}
                      className="inline-flex h-8 items-center rounded-full border border-line bg-white px-3 text-sm text-ink transition-colors hover:border-ink/40"
                    >
                      {category.name}
                    </Link>
                  </li>
                ))}
              </ul>
            )}

            <ul className="mt-6 divide-y divide-line overflow-hidden rounded-lg border border-line bg-white">
              {PATHS.map(({ href, icon: Icon, title, text }) => (
                <li key={href}>
                  <Link href={href} className="group flex items-start gap-4 p-4 transition-colors hover:bg-subtle">
                    <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg bg-sand text-ink">
                      <Icon size={18} aria-hidden="true" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium text-ink">{title}</span>
                      <span className="mt-0.5 block text-sm leading-relaxed text-muted">{text}</span>
                    </span>
                    <ArrowRight size={16} aria-hidden="true" className="mt-1 shrink-0 text-muted transition-transform group-hover:translate-x-0.5 group-hover:text-ink" />
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </Container>
    </section>
  )
}
