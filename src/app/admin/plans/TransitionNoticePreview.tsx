'use client'

import { useState } from 'react'
import { DEFAULT_NOTICE_INTRO, renderTransitionNotice } from '@/lib/plans/transition-notice.mjs'

type Audience = { shops: number; owners: number } | null
type History = { at: string; state: string; delivery: string | null }[] | null

export function TransitionNoticePreview({ audience, history }: { audience: Audience; history: History }) {
  const [intro, setIntro] = useState(DEFAULT_NOTICE_INTRO)
  const [mobile, setMobile] = useState(false)
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState(false)
  const [key] = useState(() => crypto.randomUUID())
  const [message, setMessage] = useState('')
  const notice = renderTransitionNotice({ intro, test: true, currentLimit: 10, futureLimit: 3, affected: 2 })
  async function send() {
    setBusy(true); setMessage('')
    try {
      const r = await fetch('/api/admin/plan-notice-preview', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ intro, key }) })
      if (!r.ok) { setMessage('Тестовото писмо не е изпратено. Провери настройките и квотата.'); return }
      setSent(true); setMessage('Тестовото писмо е прието за изпращане до потвърдения ти адрес.')
    } catch { setMessage('Неясен резултат. Повтори със същия ключ, за да избегнеш дублиране.') }
    finally { setBusy(false) }
  }
  return <section className="mb-8 space-y-4 rounded-lg border border-line bg-white p-5" aria-labelledby="notice-preview">
    <div><h2 id="notice-preview" className="text-lg font-semibold">Предизвестие за плановете</h2>
      <p className="mt-1 text-sm text-muted">Преглед с примерни лимити и дати. Тестът се изпраща само до потвърдения адрес на главния администратор и не стартира преход.</p></div>
    <p className="text-sm text-muted">{audience ? `Засегнати магазини: ${audience.shops}. Собственици: ${audience.owners}.` : 'Броят на получателите не може да бъде потвърден.'}</p>
    <label className="block text-sm font-medium">Въведение
      <textarea className="mt-2 block w-full rounded-lg border border-line-strong p-3" rows={3} maxLength={500} value={intro} onChange={e => setIntro(e.target.value)} />
    </label>
    <div className="flex flex-wrap gap-2">
      <button type="button" className="btn-ghost" aria-pressed={!mobile} onClick={() => setMobile(false)}>Desktop</button>
      <button type="button" className="btn-ghost" aria-pressed={mobile} onClick={() => setMobile(true)}>Mobile</button>
    </div>
    <iframe title="Преглед на тестовото предизвестие" sandbox="" srcDoc={notice.html}
      className="mx-auto block h-[650px] w-full rounded-lg border border-line" style={{ maxWidth: mobile ? 390 : 700 }} />
    <button type="button" className="btn-primary disabled:opacity-50" disabled={busy || sent || !intro.trim()} onClick={send}>Изпрати един тест до моя потвърден адрес</button>
    {message && <p role="status" className="text-sm text-muted">{message}</p>}
    <details className="text-sm text-muted"><summary>История на тестовите доставки</summary>
      {history === null ? <p>Историята е недостъпна.</p> : history.length === 0 ? <p>Няма тестови доставки.</p> : <ul>{history.map((h, i) => <li key={i}>{h.at} · {h.state} · {h.delivery ?? 'непотвърдена доставка'}</li>)}</ul>}
    </details>
  </section>
}
