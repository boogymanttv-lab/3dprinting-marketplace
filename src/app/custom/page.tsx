import { unstable_cache } from 'next/cache'
import type { Metadata } from 'next'
import { ArrowRight, Check } from 'lucide-react'
import { createAdminClient } from '@/lib/supabase/admin'
import { PageIntro } from '@/components/layout/PageIntro'
import { Container, Section, SectionHeader } from '@/components/ui/Layout'
import { ButtonLink } from '@/components/ui/Button'
import { REQUEST_STEPS } from '@/components/home/HowItWorks'
import { OpenRequests, type OpenRequest } from '@/components/home/OpenRequests'

export const revalidate = 60

export const metadata: Metadata = {
  title: '3D печат и изработка по поръчка',
  description: 'Опиши изделието, което ти трябва, и получи оферти с цена и срок от производители с 3D принтери в България. Публикуването на заявка е безплатно.',
  alternates: { canonical: '/custom' },
}

// The fields of the request form (/requests/new), in the order a maker needs them.
const CHECKLIST = [
  { title: 'Ясно заглавие и описание', text: 'Какво е изделието, за какво ще се използва, размери и важни детайли.' },
  { title: 'Референтна снимка', text: 'Скица, снимка на оригинала или подобно изделие. По избор, но много помага.' },
  { title: 'Категория и количество', text: 'Така заявката стига до правилните производители и цената е точна.' },
  { title: 'Бюджет', text: 'Диапазон от–до в евро. Можеш да го оставиш празен за договаряне.' },
  { title: 'Град и срок', text: 'За лично предаване и за изделия, които ти трябват до определена дата.' },
]

const getRequests = unstable_cache(async () => {
  const { data, error } = await createAdminClient().from('requests')
    .select('id, title, city, budget_min, budget_max, currency, created_at, category:categories(name)')
    .eq('status', 'open').order('created_at', { ascending: false }).limit(3)
  if (error) console.error('Custom page: requests unavailable', error.code)
  return (data ?? []) as unknown as OpenRequest[]
}, ['custom-open-requests'], { revalidate: 60 })

export default async function CustomPage() {
  const requests = await getRequests()
  return (
    <>
      <PageIntro
        crumbs={[{ label: 'Начало', href: '/' }, { label: 'Индивидуална изработка' }]}
        eyebrow="Индивидуална изработка"
        title="3D печат по твоя идея, без собствен принтер"
        lead="Опиши какво ти трябва. Производители с 3D принтери ти изпращат оферти с цена и срок, а ти избираш. Публикуването е безплатно и не те задължава да приемеш оферта."
        actions={<>
          <ButtonLink href="/requests/new" variant="accent" size="lg" trailing={<ArrowRight size={17} aria-hidden="true" />}>Заяви изработка</ButtonLink>
          <ButtonLink href="/requests" variant="secondary" size="lg">Отворени заявки</ButtonLink>
        </>}
      />

      <Section aria-labelledby="custom-steps">
        <Container>
          <SectionHeader id="custom-steps" eyebrow="Процес" title="Как протича" />
          <ol className="grid gap-4 md:grid-cols-3">
            {REQUEST_STEPS.map((step, index) => (
              <li key={step.title} className="rounded-xl border border-line bg-white p-6 shadow-card">
                <div className="mb-6 flex items-center justify-between">
                  <span className="inline-flex size-11 items-center justify-center rounded-lg bg-sand text-ink"><step.icon size={20} strokeWidth={1.6} aria-hidden="true" /></span>
                  <span className="font-mono text-sm text-muted" aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>
                </div>
                <h3 className="text-lg font-semibold text-ink"><span className="sr-only">Стъпка {index + 1}: </span>{step.title}</h3>
                <p className="mt-2 text-[15px] leading-relaxed text-muted">{step.text}</p>
              </li>
            ))}
          </ol>
        </Container>
      </Section>

      <Section tone="sand" aria-labelledby="custom-checklist">
        <Container className="grid gap-10 lg:grid-cols-12">
          <div className="lg:col-span-5">
            <p className="eyebrow mb-3">Добра заявка</p>
            <h2 id="custom-checklist" className="text-[28px] leading-[1.15] font-semibold text-ink md:text-4xl">Какво да включиш, за да получиш точна оферта</h2>
            <p className="mt-4 text-muted">Колкото по-конкретна е заявката, толкова по-бързо производителите могат да кажат цена и срок.</p>
          </div>
          <ul className="space-y-3 lg:col-span-7">
            {CHECKLIST.map(item => (
              <li key={item.title} className="flex gap-4 rounded-xl border border-line bg-white p-5">
                <span className="mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-ink text-white"><Check size={14} aria-hidden="true" /></span>
                <span><span className="block font-semibold text-ink">{item.title}</span><span className="mt-1 block text-[15px] text-muted">{item.text}</span></span>
              </li>
            ))}
          </ul>
        </Container>
      </Section>

      <OpenRequests requests={requests} />

      <Section tone="subtle" aria-labelledby="custom-makers" className="border-t border-line">
        <Container className="flex flex-col items-start gap-5 md:flex-row md:items-center md:justify-between">
          <div>
            <h2 id="custom-makers" className="text-2xl font-semibold text-ink">Предпочиташ да избереш производител сам?</h2>
            <p className="mt-2 text-muted">Разгледай магазините, които изпълняват поръчки, и им пиши директно.</p>
          </div>
          <ButtonLink href="/stores?type=makers" variant="secondary" trailing={<ArrowRight size={16} aria-hidden="true" />}>Производители</ButtonLink>
        </Container>
      </Section>
    </>
  )
}
