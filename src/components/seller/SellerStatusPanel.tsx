'use client'

import { useEffect, useState } from 'react'
import { Save } from 'lucide-react'
import { Field, Input } from '@/components/ui/Input'
import { buttonClass } from '@/components/ui/Button'
import { SELLER_TYPES, sellerTypeLabels, verificationLabels, type SellerType, type SellerTypeState, type VerificationStatus } from '@/lib/foundation/seller'

interface StatusData {
  enabled: boolean; shopId?: string
  profile?: { seller_type: SellerTypeState; verification_status: VerificationStatus; declared_trader: boolean | null; declared_at: string | null; declaration_id: string | null } | null
  private?: { legal_name: string | null; legal_address: string | null; tin: string | null; contact_email: string | null } | null
  declaration?: { id: string; version: number; body: string; effective_from?: string | null } | null
  verification?: { status: string; deadline_at: string | null; overdue: boolean; note: string | null } | null
}

// The Bulgarian short date already ends with a period ("8.01.2027 г."): never add a second one.
function verificationText(v: { deadline_at: string | null; overdue: boolean }) {
  const text = 'Моля, потвърди статута на магазина си' + (v.deadline_at ? ` до ${new Date(v.deadline_at).toLocaleDateString('bg-BG')}` : ' (срокът започва да тече от получаването на известието)') + (v.overdue ? ' (срокът е изтекъл; магазинът ти не е ограничен автоматично, администратор ще прегледа случая)' : '')
  return text.endsWith('.') ? text : text + '.'
}

/** The owner can always see the current status. Submission requires an active, approved declaration. */
export function SellerStatusPanel() {
  const [data, setData] = useState<StatusData | null>(null)
  const [type, setType] = useState<SellerType | ''>('')
  const [agree, setAgree] = useState(false)
  const [priv, setPriv] = useState({ legal_name: '', legal_address: '', tin: '', contact_email: '' })
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [editing, setEditing] = useState(false)
  const [submittedId, setSubmittedId] = useState<string | null>(null)

  useEffect(() => {
    fetch('/api/seller/status', { cache: 'no-store' }).then(r => r.ok ? r.json() : null).then((d: StatusData | null) => {
      if (!d?.shopId) return
      setData(d)
      if (d.profile && d.profile.seller_type !== 'unset') setType(d.profile.seller_type)
      if (d.private) setPriv({ legal_name: d.private.legal_name ?? '', legal_address: d.private.legal_address ?? '', tin: d.private.tin ?? '', contact_email: d.private.contact_email ?? '' })
    }).catch(() => {})
  }, [])

  if (!data?.shopId) return null
  const trader = type === 'trader_individual' || type === 'trader_company'
  const complete = !trader || Object.values(priv).every(v => v.trim().length > 0)

  async function save() {
    if (!type || !agree || !data?.declaration || !data.shopId) return
    setBusy(true); setMsg(null)
    try {
      const p = await fetch('/api/seller/private', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(priv) })
      if (!p.ok) throw new Error('private')
      const d = await fetch('/api/seller/declare', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ shopId: data.shopId, sellerType: type, declaredTrader: trader, declarationId: data.declaration.id }) })
      if (!d.ok) throw new Error('declare')
      setSubmittedId(data.declaration.id)
      setEditing(false)
      const refreshed = await fetch('/api/seller/status', { cache: 'no-store' })
      if (refreshed.ok) setData(await refreshed.json())
      setAgree(false)
      setMsg({ ok: true, text: 'Декларацията е записана. Следи статуса на проверката тук.' })
    } catch { setMsg({ ok: false, text: 'Не успяхме да запишем декларацията. Провери данните и опитай отново.' }) }
    finally { setBusy(false) }
  }

  const status = data.profile?.verification_status ?? 'unconfirmed'
  const submitted = !!data.declaration && (submittedId === data.declaration.id ||
    (data.profile?.declaration_id === data.declaration.id && !!data.profile.declared_at && data.profile.seller_type !== 'unset'))
  if (status === 'confirmed' && data.profile?.declaration_id && data.profile.declared_at) return (
    <p role="status" className="mb-6 mt-6 rounded-lg border border-line bg-white px-4 py-3 text-sm text-ink">
      Статус: {verificationLabels.confirmed}
    </p>
  )
  if (!data.enabled || !data.declaration) return (
    <section aria-label="Потвърждение на производителя" className="mb-6 rounded-xl border border-line bg-white p-5">
      <h2 className="font-semibold text-ink">Потвърждение на производителя</h2>
      <p className="mt-1 text-sm text-muted">Статус: {verificationLabels[status]} · {data.profile?.seller_type && data.profile.seller_type !== 'unset' ? 'Има деклариран тип' : 'Типът не е избран'}</p>
      <p className="mt-2 text-sm text-muted">Формата ще е достъпна след публикуване на одобрената декларация.</p>
    </section>
  )
  if (submitted && !editing) return (
    <section aria-label="Потвърждение на производителя" className="mb-6 mt-6 space-y-3 rounded-xl border border-line bg-white p-5">
      <h2 className="text-base font-semibold text-ink">Потвърждение на производителя</h2>
      <p role="status" className="text-sm text-ink">Декларацията е записана · Проверка: {verificationLabels[status]}</p>
      {data.profile?.seller_type && <p className="text-sm text-muted">Тип: {sellerTypeLabels[data.profile.seller_type]}</p>}
      {data.verification && <p className="text-sm text-muted">{verificationText(data.verification)}
        {data.verification.note && <> {data.verification.note}</>}</p>}
      <button type="button" className="text-sm font-medium underline" onClick={() => { setEditing(true); setAgree(false); setMsg(null) }}>
        Промени декларацията
      </button>
    </section>
  )
  return (
    <section aria-label="Потвърждение на производителя" className="mb-6 mt-6 space-y-4 rounded-xl border border-line bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-ink">Потвърждение на производителя</h2>
        <span className="text-xs text-muted">Проверка: {verificationLabels[status]}</span>
      </div>
      {data.verification && <p role="status" className="rounded-lg border border-line bg-subtle p-3 text-sm text-ink">
        {verificationText(data.verification)}
        {data.verification.note ? <span className="mt-1 block text-muted">Забележка от администратор: {data.verification.note}</span> : null}</p>}
      <fieldset className="space-y-2">
        <legend className="sr-only">Тип производител</legend>
        {SELLER_TYPES.map(t => (
          <label key={t} className="flex cursor-pointer items-center gap-2 text-sm text-ink">
            <input type="radio" name="seller_type" value={t} checked={type === t} onChange={() => setType(t)} /> {sellerTypeLabels[t]}
          </label>
        ))}
      </fieldset>
      {trader && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={type === 'trader_company' ? 'Наименование на фирмата' : 'Име'}>{f => <Input {...f} value={priv.legal_name} onChange={e => setPriv(v => ({ ...v, legal_name: e.target.value }))} />}</Field>
          <Field label="Адрес за кореспонденция">{f => <Input {...f} value={priv.legal_address} onChange={e => setPriv(v => ({ ...v, legal_address: e.target.value }))} />}</Field>
          <Field label="ЕИК / ТИН" hint="Не се показва публично.">{f => <Input {...f} value={priv.tin} onChange={e => setPriv(v => ({ ...v, tin: e.target.value }))} />}</Field>
          <Field label="Имейл за контакт">{f => <Input {...f} type="email" value={priv.contact_email} onChange={e => setPriv(v => ({ ...v, contact_email: e.target.value }))} />}</Field>
        </div>
      )}
      <div className="max-h-40 overflow-auto whitespace-pre-wrap rounded-lg border border-line bg-subtle p-3 text-sm leading-relaxed text-ink">
        <p className="mb-2 font-semibold">Декларация · версия {data.declaration.version}{data.declaration.effective_from ? ` · ${new Date(data.declaration.effective_from).toLocaleDateString('bg-BG')}` : ''}</p>
        {data.declaration.body}
      </div>
      <label className="flex cursor-pointer items-start gap-2 text-sm text-ink">
        <input type="checkbox" className="mt-0.5" checked={agree} onChange={e => setAgree(e.target.checked)} /> Декларирам, че данните са верни.
      </label>
      {msg && <p role="status" className={msg.ok ? 'text-sm text-success' : 'text-sm text-danger'}>{msg.text}</p>}
      <div className="flex flex-wrap gap-3">
        <button onClick={save} disabled={busy || !type || !agree || !complete} className={buttonClass('primary', 'md')}><Save size={15} /> {busy ? 'Запазване...' : 'Потвърди и запази декларацията'}</button>
        {editing && <button type="button" className={buttonClass('secondary', 'md')} onClick={() => { setEditing(false); setAgree(false) }}>Отказ</button>}
      </div>
    </section>
  )
}
