import Link from 'next/link'
import { ArrowRight, Banknote, Check, MessageCircle, ShieldCheck, Star } from 'lucide-react'
import { ButtonLink } from '@/components/ui/Button'
import { Container, Section, SectionHeader } from '@/components/ui/Layout'

// Every item maps to something the platform does today; nothing here is a promise or a statistic.
const TRUST = [
  {
    icon: Star,
    title: 'Отзиви от реални поръчки',
    text: 'Отзив се оставя само след изпълнена поръчка, затова оценките на производителите идват от купувачи.',
  },
  {
    icon: Banknote,
    title: 'Плащане при получаване',
    text: 'Можеш да платиш с наложен платеж при доставка или на място при лично предаване.',
  },
  {
    icon: MessageCircle,
    title: 'Директен разговор',
    text: 'Уточняваш детайли, материали и срокове с производителя в съобщенията на платформата.',
  },
  {
    icon: ShieldCheck,
    title: 'Ясни правила за безопасност',
    text: 'Не споделяй данни на карта и пари преди уговорка. Виж съветите ни за безопасни сделки.',
    href: '/safety',
  },
]

export function TrustSection() {
  return (
    <Section aria-labelledby="trust-title">
      <Container>
        <SectionHeader
          id="trust-title"
          eyebrow="Доверие"
          title="Сделки, в които знаеш с кого работиш"
        />
        <ul className="grid gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-4">
          {TRUST.map(item => (
            <li key={item.title} className="border-t border-ink pt-5">
              <item.icon size={22} strokeWidth={1.5} className="text-gold" aria-hidden="true" />
              <h3 className="mt-4 text-base font-semibold text-ink">{item.title}</h3>
              <p className="mt-2 text-[15px] leading-relaxed text-muted">{item.text}</p>
              {item.href && (
                <Link prefetch={false} href={item.href} className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-ink underline underline-offset-4 hover:text-gold">
                  Съвети за безопасност <ArrowRight size={14} aria-hidden="true" />
                </Link>
              )}
            </li>
          ))}
        </ul>
      </Container>
    </Section>
  )
}

const MAKER_POINTS = [
  'Профил на магазина с изделия и отзиви',
  'Оферти по индивидуални заявки на клиенти',
  'Поръчки и съобщения на едно място',
]

export function MakerCta() {
  return (
    <Section tone="ink" aria-labelledby="maker-cta-title">
      <Container className="grid gap-10 lg:grid-cols-12 lg:items-center">
        <div className="lg:col-span-7">
          <p className="eyebrow mb-4 text-[#D9C29A]!">За производители</p>
          <h2 id="maker-cta-title" className="text-[32px] leading-[1.1] font-semibold text-white md:text-[44px]">
            Имаш 3D принтер? Превърни го в поръчки.
          </h2>
          <p className="mt-5 max-w-xl text-lg leading-relaxed text-white/70">
            Отвори магазин, публикувай изделията си и изпращай оферти по заявките на клиенти от цяла България.
          </p>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <ButtonLink prefetch={false} href="/plans" size="lg" className="border-white bg-white text-ink hover:border-sand hover:bg-sand"
              trailing={<ArrowRight size={17} aria-hidden="true" />}>
              Отвори магазин
            </ButtonLink>
            <ButtonLink prefetch={false} href="/requests" size="lg" variant="ghost" className="border-white/25 text-white hover:bg-white/10">
              Виж отворените заявки
            </ButtonLink>
          </div>
        </div>
        <ul className="space-y-4 border-t border-white/15 pt-8 lg:col-span-5 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-10">
          {MAKER_POINTS.map(point => (
            <li key={point} className="flex items-start gap-3 text-base text-white/85">
              <span className="mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-full border border-white/25">
                <Check size={13} strokeWidth={2.25} className="text-[#D9C29A]" aria-hidden="true" />
              </span>
              {point}
            </li>
          ))}
        </ul>
      </Container>
    </Section>
  )
}
