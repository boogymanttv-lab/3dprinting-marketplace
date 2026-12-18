import type { ReactNode } from 'react'
import { AlertTriangle, Inbox } from 'lucide-react'
import { cn } from '@/lib/utils'

/** Inline loading indicator with an accessible label. */
export function Spinner({ label = 'Зареждане…', className }: { label?: string; className?: string }) {
  return (
    <span role="status" className={cn('inline-flex items-center gap-2 text-sm text-muted', className)}>
      <span aria-hidden="true" className="inline-block size-4 animate-spin rounded-full border-2 border-line-strong border-t-ink" />
      <span className="sr-only">{label}</span>
    </span>
  )
}

/** Grey placeholder block for content that is still loading. */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cn('animate-pulse rounded-lg bg-sand/70', className)} />
}

/** Skeleton shaped like a product card, for catalog grids. */
export function CardSkeleton() {
  return (
    <div className="overflow-hidden rounded-xl border border-line bg-white" aria-hidden="true">
      <Skeleton className="aspect-[4/3] rounded-none" />
      <div className="space-y-2 p-4">
        <Skeleton className="h-4 w-4/5" />
        <Skeleton className="h-4 w-1/3" />
        <Skeleton className="h-3 w-1/2" />
      </div>
    </div>
  )
}

interface StateProps {
  title: ReactNode
  description?: ReactNode
  /** Primary way forward, usually a ButtonLink. */
  action?: ReactNode
  icon?: ReactNode
  className?: string
}

/** Nothing to show yet: explain why and offer the next step. */
export function EmptyState({ title, description, action, icon, className }: StateProps) {
  return (
    <div className={cn('flex flex-col items-center rounded-xl border border-dashed border-line-strong bg-subtle px-5 py-9 text-center sm:py-12', className)}>
      <span className="mb-3 inline-flex size-10 items-center justify-center rounded-lg border border-line bg-white text-muted">
        {icon ?? <Inbox size={20} aria-hidden="true" />}
      </span>
      <h3 className="text-base font-semibold text-ink">{title}</h3>
      {description && <p className="mt-1.5 max-w-sm text-sm text-muted">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}

/** Something failed: say what, without technical detail, and offer a retry. */
export function ErrorState({ title, description, action, className }: Omit<StateProps, 'icon'>) {
  return (
    <div role="alert" className={cn('flex flex-col items-center rounded-xl border border-line bg-white px-6 py-14 text-center', className)}>
      <span className="mb-4 inline-flex size-11 items-center justify-center rounded-full bg-danger-soft text-danger">
        <AlertTriangle size={20} aria-hidden="true" />
      </span>
      <h3 className="text-base font-semibold text-ink">{title}</h3>
      {description && <p className="mt-1.5 max-w-sm text-sm text-muted">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}
