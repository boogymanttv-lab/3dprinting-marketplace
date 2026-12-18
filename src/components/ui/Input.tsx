'use client'

import { forwardRef, useId, type ComponentProps, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

const control =
  'w-full rounded-lg border border-line-strong bg-white px-3.5 text-base sm:text-[15px] text-ink placeholder:text-muted/80 ' +
  'transition-[border-color,box-shadow] duration-150 hover:border-ink/40 ' +
  'focus:outline-none focus:border-ink focus:ring-2 focus:ring-gold/25 ' +
  'disabled:cursor-not-allowed disabled:bg-subtle disabled:text-muted ' +
  'aria-invalid:border-danger aria-invalid:focus:ring-danger/15'

export const Input = forwardRef<HTMLInputElement, ComponentProps<'input'>>(function Input({ className, ...props }, ref) {
  return <input ref={ref} className={cn(control, 'h-11', className)} {...props} />
})

export const Textarea = forwardRef<HTMLTextAreaElement, ComponentProps<'textarea'>>(function Textarea({ className, ...props }, ref) {
  return <textarea ref={ref} className={cn(control, 'min-h-28 py-3 leading-relaxed', className)} {...props} />
})

export const Select = forwardRef<HTMLSelectElement, ComponentProps<'select'>>(function Select({ className, ...props }, ref) {
  return <select ref={ref} className={cn(control, 'h-11 pr-9', className)} {...props} />
})

interface FieldProps {
  label: ReactNode
  /** Helper text under the control. */
  hint?: ReactNode
  /** Error text; also marks the control invalid for assistive tech. */
  error?: ReactNode
  required?: boolean
  className?: string
  children: (props: { id: string; 'aria-describedby'?: string; 'aria-invalid'?: true; required?: boolean }) => ReactNode
}

/**
 * Label + control + hint/error, wired together with ids so screen readers announce them.
 *
 *   <Field label="Имейл" hint="Ще изпратим код за вход.">{p => <Input type="email" {...p} />}</Field>
 */
export function Field({ label, hint, error, required, className, children }: FieldProps) {
  const id = useId()
  const hintId = hint ? `${id}-hint` : undefined
  const errorId = error ? `${id}-error` : undefined
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined

  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <label htmlFor={id} className="text-sm font-medium text-ink">
        {label}
        {required && <span className="ml-0.5 text-gold" aria-hidden="true">*</span>}
      </label>
      {children({ id, 'aria-describedby': describedBy, 'aria-invalid': error ? true : undefined, required })}
      {hint && !error && <p id={hintId} className="text-[13px] text-muted">{hint}</p>}
      {error && <p id={errorId} className="text-[13px] font-medium text-danger">{error}</p>}
    </div>
  )
}
