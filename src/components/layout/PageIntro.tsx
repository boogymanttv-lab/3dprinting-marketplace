import Link from 'next/link'
import type { ReactNode } from 'react'
import { Container } from '@/components/ui/Layout'

export interface Crumb { label: string; href?: string }

/** Breadcrumbs + H1 + lead paragraph for content pages. */
export function PageIntro({ crumbs, eyebrow, title, lead, actions }: {
  crumbs: Crumb[]; eyebrow?: string; title: ReactNode; lead?: ReactNode; actions?: ReactNode
}) {
  return (
    <section className="public-intro border-b border-line bg-subtle">
      <Container className="py-7 md:py-10">
        <nav aria-label="Навигация" className="mb-6 text-sm text-muted">
          <ol className="flex flex-wrap items-center gap-1.5">
            {crumbs.map((crumb, index) => (
              <li key={crumb.label} className="flex items-center gap-1.5">
                {index > 0 && <span aria-hidden="true">/</span>}
                {crumb.href ? <Link href={crumb.href} className="hover:text-ink">{crumb.label}</Link>
                  : <span aria-current="page" className="text-ink">{crumb.label}</span>}
              </li>
            ))}
          </ol>
        </nav>
        {eyebrow && <p className="eyebrow mb-3">{eyebrow}</p>}
        <h1 className="max-w-3xl text-[30px] leading-[1.12] font-bold text-ink md:text-[40px]">{title}</h1>
        {lead && <p className="mt-3 max-w-2xl text-base leading-relaxed text-muted">{lead}</p>}
        {actions && <div className="mt-5 flex flex-col gap-2.5 sm:flex-row">{actions}</div>}
      </Container>
    </section>
  )
}
