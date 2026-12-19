'use client'
import { useState } from 'react'
import { useRouter } from 'next/navigation'

type Version = { id: string; version: number; body: string; active: boolean; created_at: string }
export function SellerVerificationConfig({ versions, formOn, confirmationOn, onboardingOn, draft }: { versions: Version[]; formOn: boolean; confirmationOn: boolean; onboardingOn: boolean; draft: string }) {
  const router = useRouter()
  const [text, setText] = useState(draft)
  const [form, setForm] = useState(formOn)
  const [confirmation, setConfirmation] = useState(confirmationOn)
  const [required, setRequired] = useState(onboardingOn)
  const [reviewed, setReviewed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  async function send(payload: object) {
    setBusy(true); setMessage('')
    try {
      const r = await fetch('/api/admin/seller-verification/config', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
      if (!r.ok) throw new Error()
      setMessage('Записано.'); setReviewed(false); router.refresh()
    } catch { setMessage('Действието е отказано. Провери миграцията, активната версия и настройките.') }
    finally { setBusy(false) }
  }
  const button = 'rounded-lg bg-ink px-3 py-2 text-sm font-medium text-white disabled:opacity-50'
  return <section className="mb-6 space-y-4 rounded-xl border border-line bg-white p-5">
    <h2 className="font-semibold text-ink">Версии и настройки на декларацията</h2>
    <p className="text-sm text-muted">Черновата изисква правен преглед. Публикуването и включването са отделни действия. Нищо не се изпраща при запис.</p>
    <textarea aria-label="Текст на нова чернова" value={text} onChange={e => setText(e.target.value)} maxLength={20000} rows={10} className="w-full rounded-lg border border-line p-3 text-sm text-ink" />
    <button type="button" className={button} disabled={busy || text.trim().length < 20} onClick={() => void send({ action: 'draft', body: text })}>Запази нова чернова</button>
    <label className="flex items-start gap-2 text-sm text-ink"><input type="checkbox" checked={reviewed} onChange={e => setReviewed(e.target.checked)} /> Правният текст е прегледан и одобрен за публикуване.</label>
    <ul className="space-y-2">{versions.map(v => <li key={v.id} className="rounded-lg border border-line p-3 text-sm">
      <details><summary className="cursor-pointer">Версия {v.version} · {v.active ? 'Активна' : 'Неактивна'} · {new Date(v.created_at).toLocaleDateString('bg-BG')}</summary>
        <p className="mt-2 whitespace-pre-wrap text-muted">{v.body}</p></details>
      {!v.active && <button type="button" className={button + ' mt-2'} disabled={busy || !reviewed} onClick={() => void send({ action: 'publish', id: v.id, confirm: 'PUBLISH' })}>Публикувай тази версия</button>}
    </li>)}</ul>
    <div className="space-y-2 text-sm text-ink">
      <label className="flex gap-2"><input type="checkbox" checked={form} onChange={e => setForm(e.target.checked)} /> Покажи формата за тип</label>
      <label className="flex gap-2"><input type="checkbox" checked={confirmation} onChange={e => setConfirmation(e.target.checked)} /> Разреши управление на случаите</label>
      <p className="text-muted">Срокът е 30 дни от потвърдена доставка. Официалното уведомяване изисква отделно действие.</p>
      <button type="button" className={button} disabled={busy} onClick={() => void send({ action: 'settings', form, confirmation, confirm: 'SETTINGS' })}>Запази настройките</button>
      <label className="flex gap-2"><input type="checkbox" checked={required} onChange={e => setRequired(e.target.checked)} /> Изисквай декларация преди публично активиране на нов магазин</label>
      <p className="text-muted">Отделно действие след правен преглед и активиране на формата. Съществуващите магазини остават непроменени.</p>
      <button type="button" className={button} disabled={busy || required === onboardingOn}
        onClick={() => void send({ action: 'onboarding', required, confirm: 'ONBOARDING' })}>Запази изискването за нови магазини</button>
    </div>
    {message && <p role="status" className="text-sm text-muted">{message}</p>}
  </section>
}
