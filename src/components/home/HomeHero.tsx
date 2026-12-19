import { ArrowRight, Box, Store } from 'lucide-react'
import { SearchBar } from '@/components/search/SearchBar'
import Link from 'next/link'

type HeroCategory = { id: string; name: string; slug: string }

export function HomeHero({ categories }: { categories: HeroCategory[] }) {
  return (
    <section aria-labelledby="hero-title" className="storefront-hero">
      {/* Original editorial illustration, rendered locally. */}
      <picture>
        <source media="(max-width: 767px)" srcSet="/marketplace/studio-vase-mobile.webp" />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/marketplace/studio-vase.webp" alt="" className="storefront-hero-image" fetchPriority="high" />
      </picture>
      <div className="storefront-hero-content">
        <div className="max-w-[620px]">
          <p className="mb-3 inline-flex items-center gap-1.5 rounded-full bg-gold/10 px-3 py-1 text-[13px] font-semibold text-gold"><Box size={14} aria-hidden="true" /> Маркетплейс за 3D печат</p>
          <h1 id="hero-title" className="text-[clamp(30px,3.05vw,49px)] leading-[1.08] font-bold tracking-[-0.045em] text-ink">
            Намери, поръчай или продавай 3D принт услуги и продукти
          </h1>
          <p className="mt-3 max-w-[500px] text-[clamp(15px,1.3vw,20px)] leading-snug text-ink">
            От единични прототипи до готови изделия — намери производител за своя проект.
          </p>
          <div className="mt-4"><SearchBar size="lg" /></div>
          {categories.length > 0 && <div className="mt-3 flex flex-wrap items-center gap-2 text-[13px]">
            <span className="font-medium text-muted">Категории</span>
            {categories.slice(0, 4).map(category => <Link prefetch={false} key={category.id} href={`/category/${category.slug}`} className="rounded-full border border-line-strong bg-white/65 px-3 py-1 text-ink hover:border-gold hover:text-gold">{category.name}</Link>)}
          </div>}
          <div className="mt-5 flex flex-wrap gap-2.5">
            <Link prefetch={false} href="/custom" className="inline-flex min-h-12 items-center gap-2 rounded-lg bg-gold px-5 text-sm font-semibold text-white hover:bg-gold-hover"><Box size={19} aria-hidden="true" /> Разгледай услугите <ArrowRight size={15} aria-hidden="true" /></Link>
            <Link prefetch={false} href="/plans" className="inline-flex min-h-12 items-center gap-2 rounded-lg border border-line-strong bg-white/85 px-5 text-sm font-semibold text-ink hover:bg-white"><Store size={19} aria-hidden="true" /> Стани производител</Link>
          </div>
        </div>
      </div>
    </section>
  )
}
