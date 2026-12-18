'use client'

import { useEffect, useId, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { cn } from '@/lib/utils'

interface DialogProps {
  open: boolean
  onClose: () => void
  title: ReactNode
  description?: ReactNode
  children?: ReactNode
  /** Buttons rendered at the bottom, right-aligned on desktop. */
  footer?: ReactNode
  /** "sheet" slides from the side on small screens (navigation, filters). */
  variant?: 'center' | 'sheet'
  /** Vertical placement of a centre dialog: "top" suits search and pickers. */
  align?: 'center' | 'top'
  className?: string
}

/**
 * Accessible modal built on the native <dialog> element: focus is trapped and restored by the
 * browser, Escape closes it, the page behind is inert, and a click on the backdrop closes it.
 * Mark the field that should receive focus on open with `data-autofocus`.
 */
export function Dialog({ open, onClose, title, description, children, footer, variant = 'center', align = 'center', className }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const descriptionId = useId()

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (open && !dialog.open) {
      dialog.showModal()
      // React's autoFocus runs before showModal(); move focus to the marked field explicitly.
      dialog.querySelector<HTMLElement>('[data-autofocus]')?.focus()
    }
    if (!open && dialog.open) dialog.close()
  }, [open])

  useEffect(() => {
    if (!open) return
    const { overflow } = document.body.style
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = overflow }
  }, [open])

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onCancel={event => { event.preventDefault(); onClose() }}
      onClick={event => { if (event.target === ref.current) onClose() }}
      className={cn(
        'm-0 max-h-none max-w-none bg-transparent p-0 text-ink backdrop:bg-ink/40',
        variant === 'center' && 'fixed inset-0 mx-auto h-fit w-[calc(100%-32px)] max-w-lg overflow-visible',
        variant === 'center' && (align === 'top' ? 'mt-[12vh] mb-auto' : 'my-auto'),
        variant === 'sheet' && 'fixed inset-y-0 right-0 left-auto h-dvh w-[min(100%,380px)]',
      )}
    >
      {open && (
        <div
          className={cn(
            'flex flex-col bg-white shadow-overlay',
            variant === 'center' && 'rounded-lg border border-line',
            variant === 'sheet' && 'h-full border-l border-line',
            className,
          )}
        >
          <div className="flex items-start justify-between gap-4 border-b border-line px-5 pt-4 pb-4 sm:px-6">
            <div>
              <h2 id={titleId} className="text-lg font-bold text-ink">{title}</h2>
              {description && <p id={descriptionId} className="mt-1 text-sm text-muted">{description}</p>}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Затвори"
              className="-mr-1.5 inline-flex size-9 shrink-0 items-center justify-center rounded-lg text-muted transition-colors hover:bg-subtle hover:text-ink"
            >
              <X size={18} aria-hidden="true" />
            </button>
          </div>
          {children && <div className={cn('px-5 pt-4 pb-5 sm:px-6', variant === 'sheet' && 'flex-1 overflow-y-auto')}>{children}</div>}
          {footer && (
            <div className="flex flex-col-reverse gap-2 border-t border-line px-5 py-4 sm:flex-row sm:justify-end sm:px-6">
              {footer}
            </div>
          )}
        </div>
      )}
    </dialog>
  )
}
