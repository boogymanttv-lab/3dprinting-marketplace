import { ArrowRight, Check } from 'lucide-react'
import { ButtonLink } from '@/components/ui/Button'
import { Container } from '@/components/ui/Layout'
import { SearchBar } from '@/components/search/SearchBar'
import { PrintIllustration } from './PrintIllustration'

// The fields a real request has (see /requests/new): the card shows the path, not invented data.
const REQUEST_FIELDS = ['Описание и размери', 'Референтна снимка', 'Бюджет от–до', 'Срок и количество']

export function HomeHero() {
  return (
    <section aria-labelledby="hero-title" className="relative overflow-hidden border-b border-line bg-white">
      <Container className="grid items-center gap-12 py-14 md:py-20 lg:grid-cols-12 lg:gap-10 lg:py-24">
        <div className="lg:col-span-6 xl:col-span-6">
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

          <div className="mt-10 max-w-xl">
            <p className="mb-2 text-sm font-medium text-ink">Търсиш нещо конкретно?</p>
            <SearchBar size="lg" />
          </div>
        </div>

        <div className="relative lg:col-span-6 xl:col-span-6">
          <div className="relative overflow-hidden rounded-xl border border-line bg-sand">
            <PrintIllustration className="block h-auto w-full" />
          </div>

          <div className="relative -mt-16 ml-4 max-w-[260px] rounded-xl border border-line bg-white p-5 shadow-overlay sm:absolute sm:bottom-6 sm:left-6 sm:mt-0 sm:ml-0 lg:-left-10 lg:bottom-10">
            <p className="font-mono text-[11px] font-medium tracking-[0.08em] text-gold uppercase">Заявка за изработка</p>
            <ul className="mt-3 space-y-2.5">
              {REQUEST_FIELDS.map(field => (
                <li key={field} className="flex items-center gap-2.5 text-sm text-ink">
                  <span className="inline-flex size-5 items-center justify-center rounded-full bg-ink text-white">
                    <Check size={12} strokeWidth={2.5} aria-hidden="true" />
                  </span>
                  {field}
                </li>
              ))}
            </ul>
            <p className="mt-4 border-t border-line pt-3 text-[13px] text-muted">Производителите отговарят с цена и срок.</p>
          </div>
        </div>
      </Container>
    </section>
  )
}
