'use client'
import { useState } from 'react'
import { useRouter } from 'next/navigation'

// One small client form for every Phase 4 action (report, complaint, decision, notice...). It posts JSON and shows the answer; no styling of its own beyond the
// existing tokens. Fixed values (ids) are sent as `fixed`; the server re-validates everything.
export type Field = { name: string; label: string; type?: 'text' | 'textarea' | 'select' | 'number' | 'checkbox' | 'email'; options?: [string, string][]; required?: boolean; max?: number; initial?: string | boolean }
const input = 'w-full rounded-lg border border-line bg-white px-3 py-2 text-sm text-ink outline-none focus:border-ink'

export function ActionForm({ endpoint, method = 'POST', fields, fixed = {}, submit, success, compact, errors }: {
  endpoint: string; method?: 'POST' | 'PUT' | 'PATCH'; fields: Field[]; fixed?: Record<string, unknown>; submit: string; success: string; compact?: boolean; errors?: Record<string, string>
}) {
  const router = useRouter()
  const [values, setValues] = useState<Record<string, string | boolean>>(() => Object.fromEntries(fields.map(f => [f.name, f.initial ?? (f.type === 'checkbox' ? false : '')])))
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  async function send(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setMsg(null)
    const payload: Record<string, unknown> = { ...fixed }
    for (const f of fields) { const v = values[f.name]; payload[f.name] = f.type === 'number' ? (v === '' ? undefined : Number(v)) : f.type === 'checkbox' ? v : String(v).trim() === '' ? undefined : v }
    try {
      const res = await fetch(endpoint, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) })
      const data = await res.json().catch(() => ({}))
      if (res.ok) { setMsg({ ok: true, text: success }); router.refresh() }
      else setMsg({ ok: false, text: (typeof data.error === 'string' && errors?.[data.error]) || (res.status === 429 ? 'Твърде много опити. Опитай по-късно.' : res.status === 400 ? 'Провери въведените данни.' : 'Не успяхме да запазим. Опитай отново.') })
    } catch { setMsg({ ok: false, text: 'Няма връзка. Опитай отново.' }) } finally { setBusy(false) }
  }
  return (
    <form onSubmit={send} className={compact ? 'space-y-2' : 'space-y-3'}>
      {fields.map(f => <label key={f.name} className={f.type === 'checkbox' ? 'flex cursor-pointer items-start gap-2 text-sm text-ink' : 'block text-sm text-ink'}>
        {f.type === 'checkbox' ? <><input type="checkbox" className="mt-0.5" checked={Boolean(values[f.name])} onChange={e => setValues(v => ({ ...v, [f.name]: e.target.checked }))} />{f.label}</> : <>
          <span className="mb-1 block text-muted">{f.label}</span>
          {f.type === 'textarea' ? <textarea className={input} rows={3} maxLength={f.max} required={f.required} value={String(values[f.name])} onChange={e => setValues(v => ({ ...v, [f.name]: e.target.value }))} />
            : f.type === 'select' ? <select className={input} required={f.required} value={String(values[f.name])} onChange={e => setValues(v => ({ ...v, [f.name]: e.target.value }))}><option value="">Избери…</option>{f.options?.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
            : <input className={input} type={f.type ?? 'text'} maxLength={f.max} required={f.required} value={String(values[f.name])} onChange={e => setValues(v => ({ ...v, [f.name]: e.target.value }))} />}</>}
      </label>)}
      <button type="submit" disabled={busy} className="rounded-lg bg-ink px-4 py-2 text-sm font-medium text-white disabled:opacity-50">{busy ? 'Изпращане…' : submit}</button>
      {msg && <p role="status" className={msg.ok ? 'text-sm text-success' : 'text-sm text-danger'}>{msg.text}</p>}
    </form>
  )
}
