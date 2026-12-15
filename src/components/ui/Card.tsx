import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

type CardTone = 'white' | 'subtle' | 'sand'

const tones: Record<CardTone, string> = {
  white: 'bg-white',
  subtle: 'bg-subtle',
  sand: 'bg-sand border-transparent',
}

interface CardProps extends ComponentProps<'div'> {
  tone?: CardTone
  /** Adds a hover state for cards that sit inside a link. */
  interactive?: boolean
  padded?: boolean
}

export function Card({ tone = 'white', interactive, padded = true, className, ...props }: CardProps) {
  return (
    <div
      className={cn(
        'rounded-xl border border-line shadow-card',
        tones[tone],
        padded && 'p-5 sm:p-6',
        interactive && 'transition-[border-color,box-shadow,transform] duration-200 hover:border-line-strong hover:shadow-raised',
        className,
      )}
      {...props}
    />
  )
}

export function CardTitle({ className, ...props }: ComponentProps<'h3'>) {
  return <h3 className={cn('text-base font-semibold text-ink', className)} {...props} />
}

export function CardDescription({ className, ...props }: ComponentProps<'p'>) {
  return <p className={cn('text-sm leading-relaxed text-muted', className)} {...props} />
}
