import type { ReactNode } from 'react'

export function Tooltip({ label, children, className = '' }: { label: string; children: ReactNode; className?: string }) {
  return (
    <span className={`group/tooltip relative inline-flex shrink-0 ${className}`}>
      {children}
      <span aria-hidden="true" className="pointer-events-none absolute top-full right-0 z-50 mt-1 hidden whitespace-nowrap rounded-lg bg-ink px-2.5 py-1.5 text-xs font-medium text-white shadow-overlay group-hover/tooltip:block group-focus-within/tooltip:block">
        {label}
      </span>
    </span>
  )
}
