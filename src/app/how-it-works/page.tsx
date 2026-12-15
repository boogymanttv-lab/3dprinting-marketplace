import Link from 'next/link'
import type { Metadata } from 'next'
import { ArrowRight, ArrowUpRight, Hammer, PencilRuler, ShoppingBag } from 'lucide-react'
import { PageIntro } from '@/components/layout/PageIntro'
import { Container, Section, SectionHeader } from '@/components/ui/Layout'
import { ButtonLink } from '@/components/ui/Button'
import { REQUEST_STEPS } from '@/components/home/HowItWorks'
import { TrustSection, MakerCta } from '@/components/home/TrustAndMakerCta'

export const metadata: Metadata = {
  title: 'Как работи',
  description: 'Как се поръчва 3D печат по заявка, как се купуват готови изделия и как производителите продават и изпращат оферти в 3DPrintingBG.',
  alternates: { canonical: '/how-it-works' },
}

const PATHS = [
  { icon: PencilRuler, title: 'Поръчай изработка', text: 'Опиши изделието в заявка и получи оферти от производители.', href: '/custom', cta: 'Индивидуална изработка' },
  { icon: ShoppingBag, title: 'Купи готово изделие', text: 'Разгледай каталога, сравни цени и поръчай директно от магазина.', href: '/listings', cta: 'Към каталога' },
  { icon: Hammer, title: 'Продавай и изпълнявай поръчки', text: 'Отвори магазин, публикувай изделия и отговаряй на заявки.', href: '/plans', cta: 'Планове за производители' },
]

// Mirrors the order form: delivery to an office, an address or in person; payment options are
// listed per order and depend on the shop.
const BUY_STEPS = [
  { title: 'Намери изделие', text: 'Търси или филтрирай каталога по категория, цена, материал и град.' },
  { title: 'Поръчай', text: 'Добави в количката, избери доставка до офис, до адрес или лично предаване и потвърди.' },
  { title: 'Плати и получи', text: 'Начините на плащане за всяка поръчка са посочени при поръчката. Статуса следиш в „Моите поръчки“.' },
  { title: 'Остави отзив', text: 'След изпълнена поръчка можеш да оцениш магазина. Така отзивите идват само от реални купувачи.' },
]

const MAKER_STEPS = [
  { title: 'Отвори магазин', text: 'Регистрирай се и създай профил на магазина. Има безплатен план за начало.' },
  { title: 'Публикувай изделия', text: 'Добави снимки, цена и материал. Обявите се показват в каталога и в категориите.' },
  { title: 'Изпращай оферти', text: 'Отговаряй на отворените заявки с цена и срок. Клиентът вижда офертата ти лично.' },
  { title: 'Изпълнявай поръчки', text: 'Поръчките, съобщенията и отзивите управляваш от таблото на магазина.' },
]

function Steps({ steps }: { steps: { title: string; text: string }[] }) {
  return (
    <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {steps.map((step, index) => (
        <li key={step.title} className="rounded-xl border border-line bg-white p-6">
          <span className="font-mono text-sm text-gold" aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>
          <h3 className="mt-4 text-base font-semibold text-ink"><span className="sr-only">Стъпка {index + 1}: </span>{step.title}</h3>
          <p className="mt-2 text-[15px] leading-relaxed text-muted">{step.text}</p>
        </li>
      ))}
    </ol>
  )
}

export default function HowItWorksPage() {
  return (
    <>
      <PageIntro
        crumbs={[{ label: 'Начало', href: '/' }, { label: 'Как работи' }]}
        eyebrow="Как работи"
        title="Три начина да използваш 3DPrintingBG"
        lead="Поръчай изделие по твоя идея, купи готово от каталога или продавай като производител. Ето какво се случва на всяка стъпка."
      />

      <Section aria-label="Начини на използване">
        <Container>
          <ul className="grid gap-4 md:grid-cols-3">
            {PATHS.map(path => (
              <li key={path.title}>
                <Link href={path.href} className="group flex h-full flex-col rounded-xl border border-line bg-white p-6 transition-[border-color,box-shadow] hover:border-line-strong hover:shadow-raised">
                  <span className="inline-flex size-11 items-center justify-center rounded-lg bg-sand text-ink"><path.icon size={20} strokeWidth={1.6} aria-hidden="true" /></span>
                  <h2 className="mt-6 text-lg font-semibold text-ink">{path.title}</h2>
                  <p className="mt-2 flex-1 text-[15px] leading-relaxed text-muted">{path.text}</p>
                  <span className="mt-5 inline-flex items-center gap-1 text-sm font-medium text-ink group-hover:text-gold">{path.cta} <ArrowUpRight size={15} aria-hidden="true" /></span>
                </Link>
              </li>
            ))}
          </ul>
        </Container>
      </Section>

      <Section tone="subtle" aria-labelledby="custom-flow" className="border-y border-line">
        <Container>
          <SectionHeader id="custom-flow" eyebrow="Изработка по поръчка" title="От заявка до готово изделие"
            action={<ButtonLink href="/custom" variant="secondary" trailing={<ArrowRight size={16} aria-hidden="true" />}>Подробно</ButtonLink>} />
          <ol className="grid gap-4 md:grid-cols-3">
            {REQUEST_STEPS.map((step, index) => (
              <li key={step.title} className="rounded-xl border border-line bg-white p-6">
                <span className="font-mono text-sm text-gold" aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>
                <h3 className="mt-4 text-base font-semibold text-ink"><span className="sr-only">Стъпка {index + 1}: </span>{step.title}</h3>
                <p className="mt-2 text-[15px] leading-relaxed text-muted">{step.text}</p>
              </li>
            ))}
          </ol>
        </Container>
      </Section>

      <Section aria-labelledby="buy-flow">
        <Container>
          <SectionHeader id="buy-flow" eyebrow="Готови изделия" title="Покупка от каталога"
            action={<ButtonLink href="/listings" variant="secondary" trailing={<ArrowRight size={16} aria-hidden="true" />}>Към каталога</ButtonLink>} />
          <Steps steps={BUY_STEPS} />
        </Container>
      </Section>

      <Section tone="subtle" aria-labelledby="maker-flow" className="border-y border-line">
        <Container>
          <SectionHeader id="maker-flow" eyebrow="За производители" title="Продажби и поръчки по заявка"
            action={<ButtonLink href="/plans" variant="secondary" trailing={<ArrowRight size={16} aria-hidden="true" />}>Планове</ButtonLink>} />
          <Steps steps={MAKER_STEPS} />
        </Container>
      </Section>

      <TrustSection />
      <MakerCta />
    </>
  )
}
