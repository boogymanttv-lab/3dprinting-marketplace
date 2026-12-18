import Link from 'next/link'
import { forwardRef, type ComponentProps, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

export type ButtonVariant = 'primary' | 'accent' | 'secondary' | 'ghost' | 'link' | 'danger'
export type ButtonSize = 'sm' | 'md' | 'lg'

const base =
  'inline-flex items-center justify-center gap-2 whitespace-nowrap font-semibold leading-none select-none ' +
  'rounded-lg border transition-[background-color,border-color,color,box-shadow] duration-150 ' +
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold ' +
  'disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50'

const variants: Record<ButtonVariant, string> = {
  primary: 'bg-gold text-white border-gold hover:bg-gold-hover',
  accent: 'bg-gold text-white border-gold hover:bg-gold-hover hover:border-gold-hover',
  secondary: 'bg-white text-ink border-line-strong hover:border-ink hover:bg-subtle',
  ghost: 'bg-transparent text-ink border-transparent hover:bg-subtle',
  link: 'bg-transparent text-ink border-transparent underline-offset-4 hover:underline px-0! h-auto!',
  danger: 'bg-white text-danger border-line-strong hover:border-danger hover:bg-danger-soft',
}

const sizes: Record<ButtonSize, string> = {
  sm: 'h-9 px-3.5 text-[13px]',
  md: 'h-11 px-5 text-sm',
  lg: 'h-12 px-6 text-[15px]',
}

export function buttonClass(variant: ButtonVariant = 'primary', size: ButtonSize = 'md', className?: string) {
  return cn(base, variants[variant], sizes[size], className)
}

interface CommonProps {
  variant?: ButtonVariant
  size?: ButtonSize
  /** Icon rendered before the label. */
  leading?: ReactNode
  /** Icon rendered after the label. */
  trailing?: ReactNode
  loading?: boolean
}

type ButtonProps = CommonProps & ComponentProps<'button'>

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant, size, leading, trailing, loading, className, children, disabled, type = 'button', ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={buttonClass(variant, size, className)}
      {...props}
    >
      {loading ? <Spinner /> : leading}
      {children}
      {trailing}
    </button>
  )
})

type ButtonLinkProps = CommonProps & ComponentProps<typeof Link>

/** A link that looks like a button. Use for navigation; use <Button> for actions. */
export function ButtonLink({ variant, size, leading, trailing, className, children, ...props }: ButtonLinkProps) {
  return (
    <Link className={buttonClass(variant, size, className)} {...props}>
      {leading}
      {children}
      {trailing}
    </Link>
  )
}

function Spinner() {
  return (
    <span
      aria-hidden="true"
      className="inline-block size-4 animate-spin rounded-full border-2 border-current border-r-transparent"
    />
  )
}
