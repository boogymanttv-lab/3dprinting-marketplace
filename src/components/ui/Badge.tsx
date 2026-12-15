import { cn } from '@/lib/utils'

export type BadgeVariant = 'default' | 'neutral' | 'gold' | 'success' | 'warning' | 'danger' | 'info' | 'muted' | 'outline'

interface BadgeProps {
  children: React.ReactNode
  variant?: BadgeVariant
  className?: string
}

const variantStyles: Record<BadgeVariant, string> = {
  default: 'bg-gold-soft text-gold',
  gold: 'bg-gold-soft text-gold',
  neutral: 'bg-sand text-ink',
  success: 'bg-success-soft text-success',
  warning: 'bg-warning-soft text-warning',
  danger: 'bg-danger-soft text-danger',
  info: 'bg-subtle text-ink border border-line',
  muted: 'bg-subtle text-muted',
  outline: 'bg-white text-ink border border-line-strong',
}

export function Badge({ children, variant = 'default', className }: BadgeProps) {
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium leading-5', variantStyles[variant], className)}>
      {children}
    </span>
  )
}
