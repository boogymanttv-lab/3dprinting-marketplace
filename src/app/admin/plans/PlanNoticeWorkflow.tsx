'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { DEFAULT_NOTICE_INTRO, noticeDates, renderTransitionNotice } from '@/lib/plans/transition-notice.mjs'
import type { NoticeWorkflow } from '@/lib/plans/notice-workflow'

export function PlanNoticeWorkflow({ workflow, proposed, sendingReady }: { workflow: NoticeWorkflow | null; proposed: string; sendingReady: boolean }) {
  const router = useRouter()
  const [intro, setIntro] = useState(DEFAULT_NOTICE_INTRO)
  const [start, setStart] = useState(proposed)
  const [shop, setShop] = useState('')
  const [version, setVersion] = useState('')
  const [frozen, setFrozen] = useState('')
  const [attempts, setAttempts] = useState<{ at: string; state: string; delivery: string | null }[]>([])
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const dates = noticeDates(start)
  const row = workflow?.audience.find(a => a.shop_id === shop) ?? workflow?.audience[0]
  const selected = workflow?.versions.find(v => v.id === version) ?? workflow?.versions[0]
  const preview = row && dates ? renderTransitionNotice({ intro, currentLimit: row.current_cap, futureLimit: row.future_cap,
    affected: row.excess_count, startDate: dates.startLabel, endDate: dates.endLabel }).html : ''
  async function action(payload: object) {
    setBusy(true); setMessage('')
    try {
      const r = await fetch('/api/admin/plan-notices', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
      const data = await r.json()
      if (!r.ok) { setMessage(data.error ?? 'Действието е отказано.'); return }
      if (data.id) setVersion(data.id)
      setFrozen(''); setMessage('Действието е записано.'); router.refresh()
    } catch { setMessage('Неясен резултат. Презареди и провери историята преди повторение.') }
    finally { setBusy(false) }
  }
  async function showFrozen(id: string) {
    setBusy(true)
    try {
      const r = await fetch('/api/admin/plan-notices?recipient=' + encodeURIComponent(id), { cache: 'no-store' })
      if (!r.ok) throw new Error()
      const data = await r.json()
      setFrozen(data.html); setAttempts(data.history ?? [])
    } catch { setMessage('Запазеният преглед е недостъпен.') }
    finally { setBusy(false) }
  }
  return <section className="mb-8 space-y-4 rounded-lg border border-line bg-white p-5">
    <h2 className="text-lg font-semibold">Договорни предизвестия за плановете</h2>
    <p className="text-sm text-muted">Служебно договорно предизвестие. Този процес не използва маркетингови списъци или съгласия.</p>
    {!workflow && <p role="status">Защитеният процес изисква одобрената SQL миграция. Изпращането е блокирано.</p>}
    {workflow && <>
      <p>Получатели с променени условия и без действащо предизвестие — {workflow.audience.length} магазина.</p>
      <label className="block">Предложено начало
        <input type="date" className="ml-3 rounded border border-line p-2" value={start} onChange={e => setStart(e.target.value)} />
      </label>
      <p className="text-sm text-muted">Планиран край — {dates?.endLabel ?? 'невалидна дата'}. При по-късна доставка се осигуряват поне 30 пълни дни.</p>
      <label className="block">Въведение
        <textarea className="mt-2 block w-full rounded border border-line p-3" maxLength={500} value={intro} onChange={e => setIntro(e.target.value)} />
      </label>
      <label className="block">Получател за преглед
        <select className="ml-3 rounded border border-line p-2" value={row?.shop_id ?? ''} onChange={e => { setShop(e.target.value); setFrozen('') }}>
          {workflow.audience.map(a => <option key={a.shop_id} value={a.shop_id}>{a.name} · {a.current_cap ?? '∞'} → {a.future_cap ?? '∞'}</option>)}
        </select>
      </label>
      <div className="flex flex-wrap gap-2">
        <button className="btn-ghost" onClick={() => setFrozen('')}>Преглед на черновата</button>
        <button className="btn-primary" disabled={busy || !row || !dates || !intro.trim()} onClick={() => action({ action: 'draft', intro, start })}>Запази неизменяема версия</button>
      </div>
      {preview && <iframe title="Преглед на предизвестието" sandbox="" srcDoc={preview} className="h-[560px] w-full rounded border border-line" />}
      <h3 className="font-semibold">Запазени версии и доставки</h3>
      <select className="rounded border border-line p-2" value={selected?.id ?? ''} onChange={e => { setVersion(e.target.value); setFrozen('') }}>
        {workflow.versions.map(v => <option key={v.id} value={v.id}>{v.start_on} – {v.end_on} · {v.state} · {v.recipients.length}</option>)}
      </select>
      {selected && <>
        <p className="text-sm">{selected.intro}</p>
        <div className="flex flex-wrap gap-2">
          {selected.state === 'draft' && <button className="btn-primary" disabled={busy} onClick={() => {
            if (window.confirm('Одобряваш ли целия запазен текст, датите, получателите и критерия delivered?')) action({ action: 'approve', id: selected.id, confirm: 'ОДОБРЯВАМ' })
          }}>Одобри версията</button>}
          {selected.state === 'approved' && <button className="btn-primary" disabled={busy || !sendingReady} onClick={() => {
            const confirm = window.prompt('За официално изпращане въведи ИЗПРАТИ')
            if (confirm === 'ИЗПРАТИ') action({ action: 'queue', id: selected.id, confirm })
          }}>Официално изпращане</button>}
        </div>
        {selected.state === 'approved' && !sendingReady && <p className="text-sm text-muted">Изпращането изисква активни защитен worker, бюджет и Resend webhook.</p>}
        <ul className="max-h-80 space-y-2 overflow-auto text-sm">
          {selected.recipients.map(r => <li key={r.recipient_id} className="flex flex-wrap items-center gap-2 border-b border-line pb-2">
            <span>{r.name} · {r.start_on} – {r.end_on} · {r.delivery_state ?? r.email_state ?? 'чернова'} {r.valid ? '· потвърдено' : ''}
              {r.effective_start_at && r.effective_end_at && ` · индивидуално ${new Date(r.effective_start_at).toLocaleString('bg-BG', { timeZone: 'Europe/Sofia' })} – ${new Date(r.effective_end_at).toLocaleString('bg-BG', { timeZone: 'Europe/Sofia' })}`}</span>
            <button className="btn-ghost" disabled={busy} onClick={() => showFrozen(r.recipient_id)}>Запазен текст</button>
            {sendingReady && !r.superseded && (['bounced','failed'].includes(r.delivery_state ?? '') || (!r.delivery_state && ['failed','skipped'].includes(r.email_state ?? ''))) &&
              <button className="btn-ghost" disabled={busy} onClick={() => {
                if (window.confirm('Да се изпрати повторно потвърдено неуспешното писмо?')) action({ action: 'retry', id: r.recipient_id, confirm: 'ПОВТОРИ' })
              }}>Повтори</button>}
          </li>)}
        </ul>
      </>}
      {frozen && <><iframe title="Неизменяем запазен текст" sandbox="" srcDoc={frozen} className="h-[560px] w-full rounded border border-line" />
        <ul className="text-sm text-muted">{attempts.map((a, i) => <li key={i}>{a.at} · {a.state} · {a.delivery ?? 'непотвърдено'}</li>)}</ul></>}
    </>}
    {message && <p role="status" className="text-sm">{message}</p>}
  </section>
}