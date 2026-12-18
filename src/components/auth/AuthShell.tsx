import Link from 'next/link'
import type { ReactNode } from 'react'
import { Check } from 'lucide-react'
import { LogoMark } from '@/components/LogoMark'

const POINTS = [
  'Поръчки и заявки на едно място',
  'Оферти от производители с цена и срок',
  'Магазин за продажба на 3D изделия',
]

/** Two-column frame for sign-in pages: what the account gives (left) and the form (right). */
export function AuthShell({ title, description, children, footer }: { title: string; description?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="auth-page grid min-h-[calc(100vh-4rem)] bg-white lg:grid-cols-2">
      <aside className="auth-aside hidden border-r border-line bg-subtle lg:flex lg:flex-col lg:justify-center lg:px-16 xl:px-24">
        <p className="eyebrow mb-5">3DPrintingBG</p>
        <p className="max-w-md text-[36px] leading-[1.12] font-bold tracking-[-0.02em] text-ink">
          Маркетплейс за 3D печат в България.
        </p>
        <ul className="mt-8 space-y-3">
          {POINTS.map(point => (
            <li key={point} className="flex items-center gap-3 text-[15px] text-muted">
              <span className="inline-flex size-6 items-center justify-center rounded-full bg-white text-gold ring-1 ring-line">
                <Check size={13} strokeWidth={2.5} aria-hidden="true" />
              </span>
              {point}
            </li>
          ))}
        </ul>
      </aside>

      <div className="flex items-center justify-center px-4 py-12 sm:px-8">
        <div className="w-full max-w-[420px]">
          <Link href="/" aria-label="Към началото" className="mb-5 inline-flex"><LogoMark size={44} /></Link>
          <h1 className="text-[30px] leading-tight font-bold tracking-[-0.02em] text-ink">{title}</h1>
          {description && <p className="mt-2 text-[15px] text-muted">{description}</p>}
          <div className="mt-8">{children}</div>
          {footer && <div className="mt-8 border-t border-line pt-6 text-sm text-muted">{footer}</div>}
        </div>
      </div>
    </div>
  )
}

export function AuthAlert({ tone = 'error', children }: { tone?: 'error' | 'success' | 'info'; children: ReactNode }) {
  const styles = tone === 'error'
    ? 'border-danger/20 bg-danger-soft text-danger'
    : tone === 'success' ? 'border-success/20 bg-success-soft text-success' : 'border-line bg-subtle text-ink'
  return <div role={tone === 'error' ? 'alert' : 'status'} className={`rounded-lg border px-4 py-3 text-sm ${styles}`}>{children}</div>
}
