import { ArrowRight } from 'lucide-react'
import { ButtonLink } from '@/components/ui/Button'
import { Container } from '@/components/ui/Layout'

export default function NotFound() {
  return (
    <Container className="flex min-h-[60vh] flex-col items-start justify-center py-20">
      <p className="eyebrow mb-4">Грешка 404</p>
      <h1 className="max-w-xl text-4xl leading-tight font-semibold text-ink md:text-5xl">Тази страница не съществува</h1>
      <p className="mt-4 max-w-lg text-lg text-muted">
        Възможно е обявата или заявката да е премахната, или адресът да е въведен грешно.
      </p>
      <div className="mt-8 flex flex-col gap-3 sm:flex-row">
        <ButtonLink href="/" variant="primary" size="lg">Към началото</ButtonLink>
        <ButtonLink href="/requests/new" variant="secondary" size="lg" trailing={<ArrowRight size={16} aria-hidden="true" />}>
          Заяви изработка
        </ButtonLink>
      </div>
    </Container>
  )
}
