'use client'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { CONSENT_TEXT_VERSION } from '@/lib/foundation/consent'
import { BLOCKER_LABELS, CONNECT_BLOCKER_LABELS } from '@/lib/foundation/privacy'

const btn = 'rounded-lg border border-line bg-white px-3 py-1.5 text-sm text-ink disabled:opacity-50'
const dark = 'rounded-lg bg-ink px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50'

/** G2: the person's own marketing e-mail choice. Default is off; transactional e-mails are not affected. */
export function MarketingToggle({ initial }: { initial: boolean }) {
  const [on, setOn] = useState(initial); const [busy, setBusy] = useState(false); const [err, setErr] = useState(false)
  async function flip() {
    setBusy(true); setErr(false)
    const res = await fetch('/api/consent', { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ purposes: ['marketing_email'], decision: on ? 'withdrawn' : 'granted', textVersion: CONSENT_TEXT_VERSION, source: 'account' }) }).catch(() => null)
    if (res?.ok) setOn(!on); else setErr(true)
    setBusy(false)
  }
  return <div className="flex items-center justify-between gap-4"><p className="text-sm text-muted">{on ? 'Получаваш маркетингови съобщения.' : 'Не получаваш маркетингови съобщения.'}</p>
    <button type="button" onClick={flip} disabled={busy} className={on ? btn : dark}>{on ? 'Откажи се' : 'Съгласявам се'}</button>{err && <span role="status" className="text-sm text-danger">Неуспешно.</span>}</div>
}

/** G4: read-only check first; execution needs the typed confirmation and is refused by the server while any blocker exists. */
export function ErasePanel({ requestId, userPrefix, verified }: { requestId: string; userPrefix: string; verified: boolean }) {
  const router = useRouter(); const [res, setRes] = useState<{ blockers: { code: string; count: number }[]; can_erase: boolean } | null>(null)
  const [confirm, setConfirm] = useState(''); const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false)
  async function call(payload: object) {
    setBusy(true); setMsg('')
    const r = await fetch(`/api/admin/privacy/${requestId}/erase`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) }); const j = await r.json().catch(() => ({}))
    setBusy(false); return { r, j }
  }
  return <div className="mt-2 space-y-2 rounded-lg border border-line bg-subtle p-3 text-sm">
    <button type="button" className={btn} disabled={busy} onClick={async () => { const { j } = await call({ action: 'check' }); if (j.blockers) setRes(j) }}>Провери блокери (само четене)</button>
    {res && (res.can_erase ? <p className="text-ink">Няма блокери. Ще бъдат запазени поръчките като финансов запис, фактурите и ledger, регистърът на съгласията и одитът.</p>
      : <ul className="list-disc pl-5 text-danger">{res.blockers.map(b => <li key={b.code}>{BLOCKER_LABELS[b.code] ?? b.code} ({b.count})</li>)}</ul>)}
    {res?.can_erase && verified && <div className="flex flex-wrap items-center gap-2"><input className="rounded-lg border border-line px-2 py-1" placeholder={`Въведи ERASE:${userPrefix}`} value={confirm} onChange={e => setConfirm(e.target.value)} />
      <button type="button" className={dark} disabled={busy || confirm !== `ERASE:${userPrefix}`} onClick={async () => { const { r, j } = await call({ action: 'execute', confirm }); setMsg(r.ok ? 'Акаунтът е анонимизиран.' : `Отказано: ${j.error ?? r.status}`); if (r.ok) router.refresh() }}>Анонимизирай необратимо</button></div>}
    {res?.can_erase && !verified && <p className="text-muted">Първо потвърди самоличността.</p>}
    {msg && <p role="status" className="text-ink">{msg}</p>}</div>
}

/** G5: dry run or applying; applying is a separate explicit button. */
export function RetentionRun() {
  const [out, setOut] = useState(''); const [busy, setBusy] = useState(false)
  async function run(apply: boolean) {
    if (apply && !window.confirm('Ще бъдат изтрити/занулени данни по включените политики. Продължаваш ли?')) return
    setBusy(true); const r = await fetch('/api/admin/retention', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ apply }) }); const j = await r.json().catch(() => ({}))
    setOut(j.skipped ? 'Правилото „data_retention“ е изключено.' : JSON.stringify(j.counts ?? j)); setBusy(false)
  }
  return <div className="space-y-2"><div className="flex gap-2"><button type="button" className={btn} disabled={busy} onClick={() => run(false)}>Пробно пускане</button>
    <button type="button" className={dark} disabled={busy} onClick={() => run(true)}>Приложи</button></div>{out && <p role="status" className="break-all text-sm text-muted">{out}</p>}</div>
}

/** One-click unsubscribe page action. */
export function UnsubscribeButton({ token }: { token: string }) {
  const [state, setState] = useState<'idle' | 'done' | 'error'>('idle')
  async function go() { const r = await fetch(`/api/marketing/unsubscribe?t=${encodeURIComponent(token)}`, { method: 'POST' }).catch(() => null); setState(r?.ok ? 'done' : 'error') }
  return state === 'done' ? <p role="status" className="text-ink">Отписан си от маркетингови съобщения.</p>
    : <div className="space-y-2"><button type="button" className={dark} onClick={go}>Отпиши ме</button>{state === 'error' && <p role="status" className="text-danger">Неуспешно. Опитай отново.</p>}</div>
}

/** G4: ends the platform's link to the seller's Stripe account (archive, stop card payments, notify). The Stripe account itself is never touched or closed. */
export function ConnectClosePanel({ requestId, shopPrefix, verified }: { requestId: string; shopPrefix: string; verified: boolean }) {
  const router = useRouter(); const [res, setRes] = useState<{ blockers: { code: string; count: number }[]; can_unlink: boolean } | null>(null)
  const [confirm, setConfirm] = useState(''); const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false)
  async function call(payload: object) {
    setBusy(true); setMsg('')
    const r = await fetch(`/api/admin/privacy/${requestId}/connect-close`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) }); const j = await r.json().catch(() => ({}))
    setBusy(false); return { r, j }
  }
  return <div className="mt-2 space-y-2 rounded-lg border border-line bg-subtle p-3 text-sm">
    <p className="text-muted">Прекратяване на връзката със Stripe. Акаунтът в Stripe остава на производителя; не се местят пари.</p>
    <button type="button" className={btn} disabled={busy} onClick={async () => { const { j } = await call({ action: 'check' }); if (j.blockers) setRes(j); else setMsg('Проверката не успя.') }}>Провери (само четене)</button>
    {res && (res.can_unlink ? <p className="text-ink">Няма блокери.</p> : <ul className="list-disc pl-5 text-danger">{res.blockers.map(b => <li key={b.code}>{CONNECT_BLOCKER_LABELS[b.code] ?? b.code} ({b.count})</li>)}</ul>)}
    {res?.can_unlink && verified && <div className="flex flex-wrap items-center gap-2"><input className="rounded-lg border border-line px-2 py-1" placeholder={`Въведи UNLINK:${shopPrefix}`} value={confirm} onChange={e => setConfirm(e.target.value)} />
      <button type="button" className={dark} disabled={busy || confirm !== `UNLINK:${shopPrefix}`} onClick={async () => { const { r, j } = await call({ action: 'execute', confirm }); setMsg(r.ok ? 'Връзката е прекратена.' : `Отказано: ${j.error ?? r.status}`); if (r.ok) router.refresh() }}>Прекрати връзката</button></div>}
    {res?.can_unlink && !verified && <p className="text-muted">Първо потвърди самоличността.</p>}
    {msg && <p role="status" className="text-ink">{msg}</p>}</div>
}
