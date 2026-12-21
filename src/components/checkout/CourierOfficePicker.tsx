'use client'

import { useEffect, useRef, useState } from 'react'
import { Input } from '@/components/ui/Input'

type Office = { code: string; name: string; city: string; address: string; locker: boolean }
type Courier = 'econt' | 'speedy'

function officeValue(courier: Courier, office: Office) {
  const name = courier === 'econt' ? 'Еконт' : 'Спиди'
  return `${name} ${office.locker ? 'автомат' : 'офис'} №${office.code} — ${office.name}, ${office.address}`
}

export function CourierOfficePicker({ courier, value, onChange }: {
  courier: Courier; value: string; onChange: (value: string) => void
}) {
  const [offices, setOffices] = useState<Office[]>([])
  const [status, setStatus] = useState<'loading' | 'ready' | 'unavailable'>('loading')
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [widgetOpen, setWidgetOpen] = useState(false)
  const [manual, setManual] = useState(false)
  const [retry, setRetry] = useState(0)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const frame = useRef<HTMLIFrameElement>(null)

  useEffect(() => {
    const controller = new AbortController()
    fetch(`/api/delivery/${courier}-offices`, { signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error('Unavailable')
        const data = await response.json() as { configured?: boolean; offices?: Office[] }
        if (!Array.isArray(data.offices) || !data.offices.length) throw new Error('Unavailable')
        setOffices(data.offices)
        setStatus('ready')
      })
      .catch(() => { if (!controller.signal.aborted) setStatus('unavailable') })
    return () => controller.abort()
  }, [courier, retry])

  useEffect(() => {
    if (!open) return
    function outside(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [open])

  useEffect(() => {
    if (!widgetOpen) return
    const modal = dialog.current
    modal?.showModal()
    function receive(event: MessageEvent) {
      if (event.origin !== 'https://services.speedy.bg' || event.source !== frame.current?.contentWindow) return
      const id = typeof event.data === 'number' || typeof event.data === 'string' ? String(event.data) : ''
      if (!/^\d{1,12}$/.test(id)) return
      onChange(`Спиди офис/автомат №${id}`)
      setWidgetOpen(false)
    }
    window.addEventListener('message', receive)
    return () => {
      window.removeEventListener('message', receive)
      modal?.close()
    }
  }, [widgetOpen, onChange])

  const label = courier === 'econt' ? 'Еконт' : 'Спиди'
  const term = query.trim().toLocaleLowerCase('bg-BG')
  const filtered = offices.filter(o => !term || `${o.code} ${o.name} ${o.city} ${o.address}`.toLocaleLowerCase('bg-BG').includes(term))
  const selected = offices.find(o => officeValue(courier, o) === value)
  const manualPrefix = `${label} — `

  return (
    <div ref={root} className="min-w-0 space-y-1.5" onKeyDown={e => {
      if (e.key === 'Escape' && open) { setOpen(false); trigger.current?.focus() }
    }}>
      <p className="text-sm font-medium text-ink">Офис на {label}</p>
      {!manual && status === 'loading' && <p role="status" className="text-sm text-muted">Зареждане на офисите…</p>}
      {!manual && status === 'ready' && <>
        <button ref={trigger} type="button" aria-expanded={open}
          className="flex h-11 w-full min-w-0 items-center justify-between gap-2 rounded-lg border border-line-strong bg-white px-3 text-left text-sm text-ink"
          onClick={() => { setOpen(v => !v); setQuery('') }}>
          <span className="truncate">{selected ? `№${selected.code} · ${selected.name}` : value || 'Избери офис или автомат'}</span>
          <span aria-hidden="true" className="shrink-0">⌄</span>
        </button>
        {open && <div className="rounded-lg border border-line bg-white p-2 shadow-sm">
          <Input autoFocus aria-label={`Търси офис на ${label}`} value={query} onChange={e => setQuery(e.target.value)}
            placeholder="Град, име, адрес или код" />
          <p className="px-1 py-1.5 text-xs text-muted">Намерени: {filtered.length}</p>
          <ul className="max-h-52 overflow-y-auto overscroll-contain">
            {filtered.map(o => <li key={o.code}>
              <button type="button" className="block w-full rounded-md px-2 py-2 text-left text-sm text-ink hover:bg-subtle focus:bg-subtle"
                onClick={() => { onChange(officeValue(courier, o)); setOpen(false); trigger.current?.focus() }}>
                <span className="block truncate font-medium">№{o.code} · {o.name}</span>
                <span className="block truncate text-xs text-muted">{o.address}</span>
              </button>
            </li>)}
          </ul>
        </div>}
      </>}
      {!manual && status === 'unavailable' && (courier === 'speedy'
        ? <>
          {value && <p className="truncate text-sm text-ink" role="status">{value}</p>}
          <button type="button" className="h-11 w-full rounded-lg border border-line-strong bg-white px-3 text-left text-sm text-ink"
            onClick={() => setWidgetOpen(true)}>{value ? 'Смени офиса на Спиди' : 'Избери офис или автомат на Спиди'}</button>
        </>
        : <p role="alert" className="text-sm text-muted">Списъкът е недостъпен.{' '}
          <button type="button" className="underline" onClick={() => { setStatus('loading'); setRetry(n => n + 1) }}>Опитай отново</button>
        </p>)}
      {manual && <Input aria-label={`Ръчно въведен офис на ${label}`} maxLength={450}
        placeholder="Град, име/код на офис и адрес"
        value={value.startsWith(manualPrefix) ? value.slice(manualPrefix.length) : ''}
        onChange={e => onChange(e.target.value.trim() ? manualPrefix + e.target.value : '')} />}
      <button type="button" className="text-xs font-medium text-ink underline underline-offset-2"
        onClick={() => { setManual(v => !v); setOpen(false); onChange('') }}>
        {manual ? 'Към избора от списъка' : 'Няма моя офис — въведи ръчно'}
      </button>
      <dialog ref={dialog} onClose={() => setWidgetOpen(false)}
        className="m-auto w-[min(94vw,48rem)] rounded-xl border border-line bg-white p-3 text-ink backdrop:bg-black/40">
        {widgetOpen && <>
          <div className="mb-2 flex items-center justify-between gap-2">
            <p className="text-sm font-semibold">Избор на офис на Спиди</p>
            <button type="button" className="rounded-md px-3 py-1 text-sm underline" onClick={() => setWidgetOpen(false)}>Затвори</button>
          </div>
          <iframe ref={frame} title="Официален селектор на Спиди"
            src="https://services.speedy.bg/office_locator_widget_v3/office_locator.php?lang=bg&countryId=100&showOfficesList=1&selectOfficeButtonCaption=Избери"
            className="h-[min(65vh,600px)] w-full rounded-lg border border-line" />
        </>}
      </dialog>
    </div>
  )
}
