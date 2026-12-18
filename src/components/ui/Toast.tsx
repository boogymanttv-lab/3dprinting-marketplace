'use client'

import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react'
import { CheckCircle2, AlertTriangle, Info, X } from 'lucide-react'
import { cn } from '@/lib/utils'

type ToastTone = 'success' | 'error' | 'info'

interface ToastItem {
  id: number
  tone: ToastTone
  title: string
  description?: string
}

interface ToastApi {
  show: (toast: Omit<ToastItem, 'id'> & { duration?: number }) => void
  success: (title: string, description?: string) => void
  error: (title: string, description?: string) => void
  info: (title: string, description?: string) => void
}

const ToastContext = createContext<ToastApi | null>(null)

const icons = {
  success: <CheckCircle2 size={18} className="text-success" aria-hidden="true" />,
  error: <AlertTriangle size={18} className="text-danger" aria-hidden="true" />,
  info: <Info size={18} className="text-gold" aria-hidden="true" />,
}

/** Mount once near the root. Messages are announced through a polite live region. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([])
  const nextId = useRef(1)

  const dismiss = useCallback((id: number) => setItems(list => list.filter(item => item.id !== id)), [])

  const show = useCallback<ToastApi['show']>(({ duration = 5000, ...toast }) => {
    const id = nextId.current++
    setItems(list => [...list.slice(-2), { id, ...toast }])
    window.setTimeout(() => dismiss(id), duration)
  }, [dismiss])

  const api = useMemo<ToastApi>(() => ({
    show,
    success: (title, description) => show({ tone: 'success', title, description }),
    error: (title, description) => show({ tone: 'error', title, description, duration: 8000 }),
    info: (title, description) => show({ tone: 'info', title, description }),
  }), [show])

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-20 z-[250] flex flex-col items-center gap-2 px-4 md:bottom-6 md:items-end md:px-6"
      >
        {items.map(item => (
          <div
            key={item.id}
            className={cn(
              'pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-lg border border-line border-l-[3px] border-l-gold bg-white p-4 shadow-overlay',
            )}
          >
            <span className="mt-0.5">{icons[item.tone]}</span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-ink">{item.title}</p>
              {item.description && <p className="mt-0.5 text-sm text-muted">{item.description}</p>}
            </div>
            <button
              type="button"
              onClick={() => dismiss(item.id)}
              aria-label="Затвори известието"
              className="-m-1 inline-flex size-7 items-center justify-center rounded-md text-muted hover:bg-subtle hover:text-ink"
            >
              <X size={15} aria-hidden="true" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  )
}

/** Returns the toast API. Outside a provider it is a no-op, so components stay safe to reuse. */
export function useToast(): ToastApi {
  const api = useContext(ToastContext)
  if (api) return api
  const noop = () => {}
  return { show: noop, success: noop, error: noop, info: noop }
}
