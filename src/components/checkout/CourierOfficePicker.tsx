'use client'

import { useEffect, useRef, useState } from 'react'
import { Field, Input, Select } from '@/components/ui/Input'

type Office = { code: string; name: string; city: string; address: string; locker: boolean }

function econtValue(office: Office) {
  return `Еконт ${office.locker ? 'автомат' : 'офис'} №${office.code} — ${office.name}, ${office.address}`
}

export function CourierOfficePicker({ courier, value, onChange }: {
  courier: 'econt' | 'speedy'; value: string; onChange: (value: string) => void
}) {
  const [offices, setOffices] = useState<Office[]>([])
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [retry, setRetry] = useState(0)
  const [widgetOpen, setWidgetOpen] = useState(false)
  const frame = useRef<HTMLIFrameElement>(null)

  useEffect(() => {
    if (courier !== 'econt') return
    const controller = new AbortController()
    fetch('/api/delivery/econt-offices', { signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error('Unavailable')
        const data = await response.json() as { offices: Office[] }
        if (!Array.isArray(data.offices) || !data.offices.length) throw new Error('Empty')
        setOffices(data.offices)
        setStatus('ready')
      })
      .catch(() => { if (!controller.signal.aborted) setStatus('error') })
    return () => controller.abort()
  }, [courier, retry])

  useEffect(() => {
    if (!widgetOpen || courier !== 'speedy') return
    function receive(event: MessageEvent) {
      if (event.origin !== 'https://services.speedy.bg' || event.source !== frame.current?.contentWindow) return
      // The official Speedy locator sends the selected office ID.
      const id = typeof event.data === 'number' || typeof event.data === 'string' ? String(event.data) : ''
      if (!/^\d{1,12}$/.test(id)) return
      onChange(`Спиди офис/автомат №${id}`)
      setWidgetOpen(false)
    }
    window.addEventListener('message', receive)
    return () => window.removeEventListener('message', receive)
  }, [widgetOpen, courier, onChange])

  if (courier === 'speedy') {
    return (
      <div className="space-y-2">
        <p className="text-sm font-medium text-ink">Офис на Спиди</p>
        {value && <p className="text-sm text-ink" role="status">{value}</p>}
        <button type="button" className="rounded-lg border border-line-strong px-4 py-2 text-sm font-medium text-ink" onClick={() => setWidgetOpen(open => !open)}>
          {widgetOpen ? 'Затвори избора' : value ? 'Смени офиса' : 'Избери офис на Спиди'}
        </button>
        {widgetOpen && <>
          <p className="text-xs text-muted">Отваря се официалният селектор на Спиди.</p>
          <iframe ref={frame} title="Избор на офис на Спиди"
            src="https://services.speedy.bg/office_locator_widget_v3/office_locator.php?lang=bg&countryId=100&showOfficesList=1&selectOfficeButtonCaption=Избери"
            className="h-[600px] w-full rounded-lg border border-line" />
        </>}
      </div>
    )
  }

  const normalized = query.trim().toLocaleLowerCase('bg-BG')
  const filtered = offices.filter(o => !normalized || `${o.code} ${o.name} ${o.city} ${o.address}`.toLocaleLowerCase('bg-BG').includes(normalized))
  const selected = offices.find(o => econtValue(o) === value)
  const visible = selected && !filtered.includes(selected) ? [selected, ...filtered] : filtered
  return (
    <div className="space-y-2">
      {status === 'loading' && <p role="status" className="text-sm text-muted">Зареждане на офисите на Еконт…</p>}
      {status === 'error' && <div role="alert" className="text-sm text-muted">
        Списъкът на Еконт временно е недостъпен.{' '}
        <button type="button" className="font-medium text-ink underline" onClick={() => { setStatus('loading'); setRetry(n => n + 1) }}>Опитай отново</button>
      </div>}
      {status === 'ready' && <>
        <Field label="Търси офис на Еконт" hint="Търси по град, адрес, име или код на офиса.">
          {f => <Input {...f} value={query} onChange={e => setQuery(e.target.value)} placeholder="Например Варна" />}
        </Field>
        <Field label="Офис на Еконт" required>
          {f => <Select {...f} value={selected?.code ?? ''} onChange={e => {
            const office = offices.find(o => o.code === e.target.value)
            onChange(office ? econtValue(office) : '')
          }}>
            <option value="">Избери офис ({filtered.length})</option>
            {visible.map(o => <option key={o.code} value={o.code}>№{o.code} · {o.name} · {o.address}</option>)}
          </Select>}
        </Field>
      </>}
    </div>
  )
}
