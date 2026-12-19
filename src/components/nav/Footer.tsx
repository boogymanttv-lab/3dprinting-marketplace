import { SUPPORT_EMAIL } from '@/lib/support'
import Link from 'next/link'
import { ArrowRight } from 'lucide-react'
import { createAdminClient } from '@/lib/supabase/admin'
import { cityLocation, BULGARIAN_CITIES } from '@/lib/cities'
import { CookieSettingsButton } from '@/components/CookieConsent'
import { Logo } from '@/components/LogoMark'
import { ButtonLink } from '@/components/ui/Button'
import { unstable_cache } from 'next/cache'
import { SHOPS_TAG } from '@/lib/cache-sync'

export const revalidate = 300

const getFooterData = unstable_cache(async () => {
  const admin = createAdminClient()

  const [categoryResult, cityChecks] = await Promise.all([
    admin.from('categories').select('name, slug').is('parent_id', null).order('sort_order').limit(8),
    Promise.all(
      BULGARIAN_CITIES.slice(0, 8).map(async city => {
        const { data, error } = await admin
          .from('shops')
          .select('id')
          .eq('is_active', true)
          .ilike('city', `%${city.name}%`)
          .limit(1)
        if (error) throw new Error('Unable to load public city navigation', { cause: error })
        return { city, has: (data?.length ?? 0) > 0 }
      })
    ),
  ])

  if (categoryResult.error) throw new Error('Unable to load public category navigation', { cause: categoryResult.error })
  const cities = cityChecks.filter(c => c.has).map(c => c.city)
  return { categories: categoryResult.data ?? [], cities }
}, ['public-footer-navigation-v1'], { revalidate: 300, tags: [SHOPS_TAG] })

const linkClass = 'text-sm text-muted transition-colors hover:text-ink'

function Column({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <h2 className="mb-4 text-[13px] font-semibold tracking-[0.04em] text-ink uppercase">{title}</h2>
      <ul className="space-y-2.5">{children}</ul>
    </div>
  )
}

export async function Footer() {
  const { categories, cities } = await getFooterData().catch(() => ({ categories: [], cities: [] }))

  return (
    <footer className="border-t border-line bg-subtle">
      <div className="mx-auto w-full max-w-[1640px] px-4 sm:px-8 lg:px-10">
        <div className="grid grid-cols-2 gap-x-6 gap-y-10 py-14 md:grid-cols-4 lg:grid-cols-12 lg:gap-x-8 lg:py-16">
          <div className="col-span-2 md:col-span-4 lg:col-span-4 lg:pr-8">
            <Link prefetch={false} href="/" aria-label="3DPrintingBG, начало" className="inline-block rounded-md">
              <Logo />
            </Link>
            <p className="mt-4 max-w-sm text-sm leading-relaxed text-muted">
              Платформа за 3D печат в България: поръчай изработка по твоя идея или избери готово изделие от независими производители.
            </p>
            <ButtonLink prefetch={false} href="/requests/new" variant="primary" size="sm" className="mt-6"
              trailing={<ArrowRight size={15} aria-hidden="true" />}>
              Заяви изработка
            </ButtonLink>
          </div>

          <div className="lg:col-span-2">
            <Column title="Платформа">
              <li><Link prefetch={false} href="/custom" className={linkClass}>Изработка по поръчка</Link></li>
              <li><Link prefetch={false} href="/requests" className={linkClass}>Отворени заявки</Link></li>
              <li><Link prefetch={false} href="/listings" className={linkClass}>Каталог</Link></li>
              <li><Link prefetch={false} href="/stores" className={linkClass}>Производители</Link></li>
              <li><Link prefetch={false} href="/stores" className={linkClass}>Магазини</Link></li>
              <li><Link prefetch={false} href="/how-it-works" className={linkClass}>Как работи</Link></li>
              <li><Link prefetch={false} href="/blog" className={linkClass}>Блог</Link></li>
            </Column>
          </div>

          {categories.length > 0 && (
            <div className="lg:col-span-2">
              <Column title="Категории">
                {categories.map(c => (
                  <li key={c.slug}><Link prefetch={false} href={`/category/${c.slug}`} className={linkClass}>{c.name}</Link></li>
                ))}
              </Column>
            </div>
          )}

          {cities.length > 0 && (
            <div className="lg:col-span-2">
              <Column title="Градове">
                {cities.map(c => (
                  <li key={c.slug}><Link prefetch={false} href={`/grad/${c.slug}`} className={linkClass}>3D печат {cityLocation(c.name)}</Link></li>
                ))}
              </Column>
            </div>
          )}

          <div className="lg:col-span-2">
            <Column title="Помощ">
              <li><a href={`mailto:${SUPPORT_EMAIL}`} className={linkClass}>Пиши на поддръжката</a></li>
              <li><Link prefetch={false} href="/help" className={linkClass}>Помощен център</Link></li>
              <li><Link prefetch={false} href="/plans" className={linkClass}>За производители</Link></li>
              <li><Link prefetch={false} href="/faq" className={linkClass}>Въпроси</Link></li>
              <li><Link prefetch={false} href="/safety" className={linkClass}>Безопасност</Link></li>
              <li><Link prefetch={false} href="/terms" className={linkClass}>Общи условия</Link></li>
              <li><Link prefetch={false} href="/privacy" className={linkClass}>Поверителност</Link></li>
              <li><CookieSettingsButton /></li>
            </Column>
          </div>
        </div>

        <div className="flex flex-col gap-2 border-t border-line py-6 text-[13px] text-muted sm:flex-row sm:items-center sm:justify-between">
          <p>© {new Date().getFullYear()} 3DPrintingBG. Всички права запазени.</p>
          <p className="font-mono text-[12px] tracking-wide">Направено слой по слой в България</p>
        </div>
      </div>
    </footer>
  )
}
