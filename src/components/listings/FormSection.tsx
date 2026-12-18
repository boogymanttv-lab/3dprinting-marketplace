import type { ReactNode } from 'react'

/** A titled block of a long form: heading + helper text on the left, controls on the right (stacked on mobile). */
export function FormSection({ id, title, description, children }: { id?: string; title: string; description?: string; children: ReactNode }) {
  return (
    <section id={id} aria-label={title} className="form-section grid gap-4 border-t border-line pt-6 first:border-t-0 first:pt-0 2xl:grid-cols-[200px_minmax(0,1fr)] 2xl:gap-8">
      <div>
        <h2 className="text-[17px] font-bold text-ink">{title}</h2>
        {description && <p className="mt-1 text-[13px] leading-relaxed text-muted">{description}</p>}
      </div>
      <div className="space-y-4">{children}</div>
    </section>
  )
}
