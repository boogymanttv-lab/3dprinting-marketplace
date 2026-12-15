import type { ComponentProps, ReactNode } from 'react'
import { cn } from '@/lib/utils'

/** Centred page column. 1240px max, 16px gutters on phones, 24px on tablets, 32px on desktop. */
export function Container({ className, ...props }: ComponentProps<'div'>) {
  return <div className={cn('mx-auto w-full max-w-[1240px] px-4 sm:px-6 lg:px-8', className)} {...props} />
}

type SectionTone = 'white' | 'subtle' | 'sand' | 'ink'

const tones: Record<SectionTone, string> = {
  white: 'bg-white',
  subtle: 'bg-subtle',
  sand: 'bg-sand',
  ink: 'bg-ink text-white',
}

/** Vertical rhythm for page sections: 64px on phones, 96px on desktop. */
export function Section({ tone = 'white', className, ...props }: ComponentProps<'section'> & { tone?: SectionTone }) {
  return <section className={cn('py-16 md:py-24', tones[tone], className)} {...props} />
}

interface SectionHeaderProps {
  eyebrow?: ReactNode
  title: ReactNode
  description?: ReactNode
  /** Right-aligned action on desktop (e.g. "Виж всички"). */
  action?: ReactNode
  id?: string
  className?: string
  /** Use on dark sections. */
  inverted?: boolean
}

export function SectionHeader({ eyebrow, title, description, action, id, className, inverted }: SectionHeaderProps) {
  return (
    <div className={cn('mb-10 flex flex-col gap-4 md:mb-12 md:flex-row md:items-end md:justify-between', className)}>
      <div className="max-w-2xl">
        {eyebrow && <p className={cn('eyebrow mb-3', inverted && 'text-[#D9C29A]!')}>{eyebrow}</p>}
        <h2 id={id} className={cn('text-[28px] leading-[1.15] font-semibold md:text-4xl', inverted ? 'text-white' : 'text-ink')}>
          {title}
        </h2>
        {description && (
          <p className={cn('mt-3 text-base leading-relaxed md:text-lg', inverted ? 'text-white/70' : 'text-muted')}>{description}</p>
        )}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  )
}
