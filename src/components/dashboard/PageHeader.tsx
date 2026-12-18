import Link from 'next/link'
import type { ReactNode } from 'react'
import { ArrowUpRight } from 'lucide-react'

/** Title row for dashboard pages: H1, one-line description and actions on the right. */
export function DashboardHeader({ title, description, actions }: { title: ReactNode; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="workspace-heading mb-6 flex flex-col gap-3 border-b border-line pb-5 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-[26px] leading-tight font-bold tracking-[-0.035em] text-ink md:text-[30px]">{title}</h1>
        {description && <p className="mt-1.5 text-[15px] text-muted">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap gap-2">{actions}</div>}
    </div>
  )
}

/** A number from real records, optionally linking to the page that lists them. */
export function StatCard({ label, value, href, hint }: { label: string; value: ReactNode; href?: string; hint?: ReactNode }) {
  const body = (
    <>
      <span className="flex items-center justify-between gap-2 text-[13px] text-muted">
        {label}
        {href && <ArrowUpRight size={14} aria-hidden="true" className="text-muted group-hover:text-ink" />}
      </span>
      <span className="mt-2 block text-[28px] leading-none font-bold tabular-nums text-ink">{value}</span>
      {hint && <span className="mt-2 block text-xs text-muted">{hint}</span>}
    </>
  )
  const className = 'workspace-stat group block rounded-lg border border-line bg-white p-4 sm:p-5'
  return href
    ? <Link href={href} className={`${className} transition-colors hover:border-line-strong`}>{body}</Link>
    : <div className={className}>{body}</div>
}
