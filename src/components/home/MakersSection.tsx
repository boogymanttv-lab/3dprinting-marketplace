import Image from 'next/image'
import Link from 'next/link'
import { ArrowRight, MapPin, Star } from 'lucide-react'
import { ButtonLink } from '@/components/ui/Button'
import { Container, Section, SectionHeader } from '@/components/ui/Layout'
import type { CityEntry } from '@/lib/cities'

export interface FeaturedMaker {
  id: string
  name: string
  slug: string
  logo_url: string | null
  city: string | null
  description: string | null
  rating: number
  review_count: number
  total_sales: number
  listing_count: number
}

interface Props {
  makers: FeaturedMaker[]
  shopCount: number
  cityCount: number
  cities: CityEntry[]
  tone?: 'white' | 'subtle'
}

function plural(n: number, one: string, many: string) {
  return n === 1 ? one : many
}

export function MakersSection({ makers, shopCount, cityCount, cities, tone = 'subtle' }: Props) {
  if (makers.length === 0) return null

  const reach = cityCount > 0
    ? `${shopCount} ${plural(shopCount, 'активен магазин', 'активни магазина')} в ${cityCount} ${plural(cityCount, 'град', 'града')}.`
    : `${shopCount} ${plural(shopCount, 'активен магазин', 'активни магазина')}.`

  return (
    <Section tone={tone} aria-labelledby="makers-title" className={tone === 'subtle' ? 'border-y border-line' : 'border-t border-line'}>
      <Container>
        <SectionHeader
          id="makers-title"
          eyebrow="Производители"
          title="Работилници и магазини с 3D принтери"
          description={`Разгледай профилите, изделията и отзивите им. ${reach}`}
          action={
            <ButtonLink prefetch={false} href="/stores?type=makers" variant="secondary" trailing={<ArrowRight size={16} aria-hidden="true" />}>
              Всички производители
            </ButtonLink>
          }
        />

        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {makers.map(maker => (
            <li key={maker.id}>
              <Link prefetch={false}
                href={`/stores/${maker.slug}`}
                className="group flex h-full flex-col rounded-xl border border-line bg-white p-5 transition-[border-color,box-shadow] duration-200 hover:border-line-strong hover:shadow-raised sm:p-6"
              >
                <div className="flex items-center gap-3.5">
                  <span className="relative inline-flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-line bg-sand text-base font-semibold text-ink">
                    {maker.logo_url
                      ? <Image src={maker.logo_url} alt="" fill sizes="48px" className="object-cover" />
                      : maker.name.slice(0, 1).toUpperCase()}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-base font-semibold text-ink">{maker.name}</span>
                    {maker.city && (
                      <span className="mt-0.5 flex items-center gap-1 text-sm text-muted">
                        <MapPin size={13} aria-hidden="true" /> {maker.city}
                      </span>
                    )}
                  </span>
                </div>

                <p className="mt-4 line-clamp-2 min-h-[2.75rem] text-sm leading-relaxed text-muted">
                  {maker.description?.trim() || 'Производителят още не е добавил описание.'}
                </p>

                <dl className="mt-5 grid grid-cols-3 gap-2 border-t border-line pt-4 text-sm">
                  <div>
                    <dt className="text-xs text-muted">Изделия</dt>
                    <dd className="mt-0.5 font-semibold text-ink">{maker.listing_count}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted">Продажби</dt>
                    <dd className="mt-0.5 font-semibold text-ink">{maker.total_sales}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted">Отзиви</dt>
                    <dd className="mt-0.5 flex items-center gap-1 font-semibold text-ink">
                      {maker.review_count > 0 ? (
                        <>
                          <Star size={13} className="fill-gold text-gold" aria-hidden="true" />
                          {maker.rating.toFixed(1)}
                          <span className="font-normal text-muted">({maker.review_count})</span>
                        </>
                      ) : '—'}
                    </dd>
                  </div>
                </dl>
              </Link>
            </li>
          ))}
        </ul>

        {cities.length > 0 && (
          <div className="mt-10">
            <p className="mb-3 text-sm font-medium text-ink">3D печат по градове</p>
            <ul className="flex flex-wrap gap-2">
              {cities.map(city => (
                <li key={city.slug}>
                  <Link prefetch={false} href={`/grad/${city.slug}`}
                    className="inline-flex h-9 items-center rounded-full border border-line-strong bg-white px-4 text-[13px] font-medium text-ink transition-colors hover:border-ink">
                    {city.name}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Container>
    </Section>
  )
}
