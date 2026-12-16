import Link from 'next/link'
import type { Metadata } from 'next'
import { ArrowUpRight, BookOpen, CircleHelp, FileText, Gem, Lock, PencilRuler, ShieldCheck } from 'lucide-react'
import { PageIntro } from '@/components/layout/PageIntro'
import { Container, Section } from '@/components/ui/Layout'
import { CookieSettingsButton } from '@/components/CookieConsent'
import { analyticsEnabled } from '@/lib/analytics'

import { BADGE_INFO, TOP_CRITERIA, VERIFIED_CRITERIA } from '@/lib/shop-badges'

export const metadata: Metadata = {
  title: 'Помощен център',
  description: 'Отговори на честите въпроси, как работи платформата, безопасни сделки, планове за производители и правила на 3DPrintingBG.',
  alternates: { canonical: '/help' },
}

const GROUPS = [
  {
    title: 'Започни',
    items: [
      { icon: BookOpen, title: 'Как работи', text: 'Поръчки по заявка, покупки от каталога и продажби.', href: '/how-it-works' },
      { icon: PencilRuler, title: 'Индивидуална изработка', text: 'Как да напишеш заявка, за да получиш точни оферти.', href: '/custom' },
      { icon: CircleHelp, title: 'Често задавани въпроси', text: 'Поръчки, плащане, доставка и магазини.', href: '/faq' },
    ],
  },
  {
    title: 'Сигурност и правила',
    items: [
      { icon: ShieldCheck, title: 'Безопасни сделки', text: 'Съвети и как да подадеш сигнал за подозрителна активност.', href: '/safety' },
      { icon: FileText, title: 'Общи условия', text: 'Правилата за купувачи и продавачи.', href: '/terms' },
      { icon: Lock, title: 'Поверителност', text: 'Какви данни събираме и как ги използваме.', href: '/privacy' },
    ],
  },
  {
    title: 'За производители',
    items: [
      { icon: Gem, title: 'Планове и цени', text: 'Безплатен план и платени планове с повече обяви.', href: '/plans' },
      { icon: PencilRuler, title: 'Отворени заявки', text: 'Заявки на клиенти, по които можеш да изпратиш оферта.', href: '/requests' },
    ],
  },
]

export default function HelpPage() {
  return (
    <>
      <PageIntro
        crumbs={[{ label: 'Начало', href: '/' }, { label: 'Помощен център' }]}
        eyebrow="Помощ"
        title="Помощен център"
        lead="Всичко за поръчките, заявките, магазините и правилата на платформата на едно място."
      />
      <Section>
        <Container className="space-y-14">
          {GROUPS.map(group => (
            <section key={group.title} aria-labelledby={`help-${group.title}`}>
              <h2 id={`help-${group.title}`} className="mb-5 text-xl font-semibold text-ink">{group.title}</h2>
              <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {group.items.map(item => (
                  <li key={item.href}>
                    <Link href={item.href} className="group flex h-full gap-4 rounded-xl border border-line bg-white p-5 transition-[border-color,box-shadow] hover:border-line-strong hover:shadow-raised">
                      <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg bg-sand text-ink"><item.icon size={18} strokeWidth={1.6} aria-hidden="true" /></span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center justify-between gap-2 font-semibold text-ink">{item.title}<ArrowUpRight size={16} className="text-muted group-hover:text-ink" aria-hidden="true" /></span>
                        <span className="mt-1 block text-sm text-muted">{item.text}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          <section id="badges" aria-labelledby="help-badges" className="rounded-xl border border-line bg-white p-6">
            <h2 id="help-badges" className="text-xl font-semibold text-ink">Баджове на производителите</h2>
            <p className="mt-2 text-sm text-muted">Баджовете са информация, не гаранция. Никой бадж не се купува и не зависи от абонаментен план.</p>
            <dl className="mt-5 grid gap-4 sm:grid-cols-2">
              {(['new', 'verified', 'top', 'sponsored'] as const).map(k => (
                <div key={k}><dt className="font-medium text-ink">{BADGE_INFO[k].label}</dt><dd className="mt-0.5 text-sm text-muted">{BADGE_INFO[k].description}</dd></div>
              ))}
            </dl>
            <p className="mt-5 text-sm font-medium text-ink">Критерии за „Проверен производител“</p>
            <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-muted">{VERIFIED_CRITERIA.map(c => <li key={c}>{c}</li>)}</ul>
            <p className="mt-5 text-sm font-medium text-ink">Критерии за „Топ производител“</p>
            <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-muted">{TOP_CRITERIA.map(c => <li key={c}>{c}</li>)}</ul>
          </section>

          {analyticsEnabled && <section aria-labelledby="help-privacy-settings" className="rounded-xl border border-line bg-subtle p-6">
            <h2 id="help-privacy-settings" className="font-semibold text-ink">Бисквитки и аналитика</h2>
            <p className="mt-1 text-sm text-muted">Можеш да промениш избора си за аналитичните бисквитки по всяко време.</p>
            <div className="mt-4"><CookieSettingsButton /></div>
          </section>}
        </Container>
      </Section>
    </>
  )
}
