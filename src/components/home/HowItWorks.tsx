import { ArrowRight, FileText, MessagesSquare, PackageCheck } from 'lucide-react'
import { ButtonLink } from '@/components/ui/Button'
import { Container, Section, SectionHeader } from '@/components/ui/Layout'

// Mirrors the real flow: /requests/new → private offers → accept → order (COD or in person) → review.
export const REQUEST_STEPS = [
  {
    icon: FileText,
    title: 'Опиши идеята',
    text: 'Публикувай заявка с описание, размери, референтна снимка, бюджет и срок. Отнема няколко минути.',
  },
  {
    icon: MessagesSquare,
    title: 'Получи оферти',
    text: 'Производителите изпращат цена и срок за изработка. Офертите по твоята заявка виждаш само ти.',
  },
  {
    icon: PackageCheck,
    title: 'Приеми и получи',
    text: 'Избираш офертата, която ти пасва, и поръчваш с наложен платеж или лично предаване. След това оставяш отзив.',
  },
]

/** On the home page `compact` drops the closing call to action and links to the full /how-it-works page. */
export function HowItWorks({ compact = false }: { compact?: boolean }) {
  return (
    <Section tone={compact ? 'white' : 'subtle'} id="kak-raboti" aria-labelledby="how-title" className={compact ? undefined : 'border-b border-line'}>
      <Container>
        <SectionHeader
          id="how-title"
          eyebrow="Как работи"
          title="Изработка по поръчка в три стъпки"
          description="Без нужда от собствен принтер или 3D модел. Достатъчно е да опишеш какво искаш."
          action={
            <ButtonLink prefetch={false} href={compact ? '/how-it-works' : '/requests'} variant="secondary" trailing={<ArrowRight size={16} aria-hidden="true" />}>
              {compact ? 'Как работи платформата' : 'Виж заявките'}
            </ButtonLink>
          }
        />

        <ol className="grid gap-4 md:grid-cols-3 md:gap-6">
          {REQUEST_STEPS.map((step, index) => (
            <li key={step.title} className="relative flex flex-col rounded-xl border border-line bg-white p-6 shadow-card sm:p-7">
              <div className="mb-8 flex items-center justify-between">
                <span className="inline-flex size-11 items-center justify-center rounded-lg bg-sand text-ink">
                  <step.icon size={20} strokeWidth={1.6} aria-hidden="true" />
                </span>
                <span className="font-mono text-sm text-muted" aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>
              </div>
              <h3 className="text-lg font-semibold text-ink">
                <span className="sr-only">Стъпка {index + 1}: </span>{step.title}
              </h3>
              <p className="mt-2 text-[15px] leading-relaxed text-muted">{step.text}</p>
            </li>
          ))}
        </ol>

        {!compact && <div className="mt-10 flex flex-col items-start gap-4 rounded-xl border border-line bg-white p-6 sm:flex-row sm:items-center sm:justify-between sm:p-7">
          <div>
            <p className="text-base font-semibold text-ink">Имаш идея за изделие?</p>
            <p className="mt-1 text-sm text-muted">Публикуването на заявка е безплатно и не те задължава да приемеш оферта.</p>
          </div>
          <ButtonLink prefetch={false} href="/requests/new" variant="accent" trailing={<ArrowRight size={16} aria-hidden="true" />}>
            Заяви изработка
          </ButtonLink>
        </div>}
      </Container>
    </Section>
  )
}
