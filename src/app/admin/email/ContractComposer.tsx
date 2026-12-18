'use client'

import { useCallback, useEffect, useState } from 'react'
import { EmailPreview, MailFields, TemplatePicker } from './EmailEditor'
import { noticeDates } from '@/lib/plans/transition-notice.mjs'

type Audience = { shop_id: string; name: string; current_cap: number | null; future_cap: number | null }
type Version = { id: string; start: string; end: string; state: 'draft'|'approved'|'queued'; count: number;
  subject: string; body: string; managed: boolean; delivery: { delivered: number; sent: number; failed: number } }
type Data = { audience: Audience[]; versions: Version[]; compactBody: string; sendingReady: boolean }
const btn = 'rounded-lg border border-line-strong px-3 py-2 text-sm disabled:opacity-50'
const field = 'rounded-lg border border-line p-2 text-sm'
function today() { return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Sofia' }).format(new Date()) }

export function ContractComposer() {
  const [data, setData] = useState<Data | null>(null)
  const [selected, setSelected] = useState<string[]>([])
  const [source, setSource] = useState('')
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')
  const [start, setStart] = useState(today)
  const [end, setEnd] = useState(() => noticeDates(today())?.end ?? '')
  const [previewShop, setPreviewShop] = useState('')
  const [html, setHtml] = useState('')
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const reload = useCallback(async () => {
    try {
      const r = await fetch('/api/admin/contract-email', { cache: 'no-store' })
      if (!r.ok) throw Error()
      const d = await r.json() as Data
      setData(d)
      setSelected(old => old.length ? old.filter(id => d.audience.some(a => a.shop_id === id)) : d.audience.map(a => a.shop_id))
    } catch { setStatus('Договорният процес е недостъпен.') }
  }, [])
  useEffect(() => {
    const controller = new AbortController()
    fetch('/api/admin/contract-email', { cache: 'no-store', signal: controller.signal })
      .then(async r => { if (!r.ok) throw Error(); return r.json() as Promise<Data> })
      .then(d => { if (!controller.signal.aborted) { setData(d); setSelected(d.audience.map(a => a.shop_id)) } })
      .catch(() => { if (!controller.signal.aborted) setStatus('Договорният процес е недостъпен.') })
    return () => controller.abort()
  }, [])
  function applyTemplate(s: string, b: string) { setSubject(s); setBody(b); setHtml('') }
  function loadVersion(id: string) {
    const v = data?.versions.find(x => x.id === id)
    if (!v) return
    setSource(v.id); setStart(v.start); setEnd(v.end); applyTemplate(v.subject,v.body)
    setSelected(data!.audience.map(a => a.shop_id)); setStatus('Избран е запазеният шаблон. Провери получателите.')
  }
  async function submit(action: 'preview'|'draft'|'test'|'approve'|'queue', id?: string) {
    if (action === 'test' && !confirm('Изпрати тест само до текущия администратор?')) return
    if (action === 'approve' && !confirm('Одобряваш ли тази неизменяема версия?')) return
    if (action === 'queue' && prompt('За официално изпращане въведи ИЗПРАТИ') !== 'ИЗПРАТИ') return
    setBusy(true); setStatus('')
    try {
      const confirmText = action === 'approve' ? 'ОДОБРЯВАМ' : action === 'queue' ? 'ИЗПРАТИ' : undefined
      const r = await fetch('/api/admin/contract-email', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, id, confirm: confirmText, key: crypto.randomUUID(), subject, body, start, end,
          shops: selected, source: source || null, previewShop }) })
      const d = await r.json()
      if (!r.ok) { setStatus(d.error ?? 'Действието е отказано.'); return }
      if (action === 'preview') setHtml(d.html)
      else { setStatus(action === 'test' ? 'Тестът е изпратен.' : action === 'draft' ? 'Новата чернова е запазена.' :
        action === 'approve' ? 'Версията е одобрена.' : 'Предизвестието е добавено в опашката.'); if (action !== 'test') await reload() }
    } catch { setStatus('Резултатът е непотвърден. Провери историята преди повторение.') }
    finally { setBusy(false) }
  }
  const valid = Boolean(subject.trim() && body.trim() && start && end && selected.length)
  return <section className="space-y-4 rounded-2xl border border-line p-5">
    <h2 className="text-xl font-semibold">Договорно предизвестие</h2>
    <p className="text-sm">Основание — Промяна на абонаментните планове и условията. Само потвърдената доставка стартира индивидуалния срок.</p>
    <label className="block text-sm">Използвай запазена версия<select className={field} value={source} onChange={e => loadVersion(e.target.value)}>
      <option value="">Избери версия</option>{data?.versions.map(v => <option key={v.id} value={v.id}>{v.start} – {v.end} · {v.state} · {v.count}</option>)}
    </select></label>
    <div className="flex flex-wrap gap-3"><label className="text-sm">Начало<input className={field} type="date" value={start}
      onChange={e => { setStart(e.target.value); setEnd(noticeDates(e.target.value)?.end ?? ''); setHtml('') }} /></label>
      <label className="text-sm">Край<input className={field} type="date" value={end} onChange={e => { setEnd(e.target.value); setHtml('') }} /></label></div>
    <button type="button" className={btn} disabled={!data?.compactBody} onClick={() => {
      if (body && !confirm('Да заменя ли текущия текст с компактния шаблон?')) return
      setSource(''); applyTemplate(subject || 'Промени в абонаментните планове на 3DPrintingBG', data!.compactBody)
    }}>Компактен шаблон за предизвестие</button>
    <TemplatePicker category="contract" subject={subject} body={body} apply={(s,b) => { setSource(''); applyTemplate(s,b) }} />
    <p className="text-xs text-muted">Датите в текста се попълват чрез {'{{start}}'} и {'{{end}}'}. За персонализация са налични {'{{current_limit}}'}, {'{{future_limit}}'}, {'{{affected}}'}.</p>
    <MailFields subject={subject} body={body} setSubject={s => { setSubject(s); setHtml('') }} setBody={b => { setBody(b); setHtml('') }} />
    <div><p className="font-medium">Производители с променени условия · избрани {selected.length} от {data?.audience.length ?? '…'}</p>
      <button className={btn} onClick={() => setSelected(data?.audience.map(a => a.shop_id) ?? [])}>Избери всички</button>{' '}
      <button className={btn} onClick={() => setSelected([])}>Изчисти</button>
      <div className="max-h-56 overflow-auto">{data?.audience.map(a => <label key={a.shop_id} className="flex gap-2 text-sm">
        <input type="checkbox" checked={selected.includes(a.shop_id)} onChange={e => setSelected(old => e.target.checked ? [...old,a.shop_id] : old.filter(id => id !== a.shop_id))} />
        {a.name} · {a.current_cap ?? '∞'} → {a.future_cap ?? '∞'}</label>)}</div>
    </div>
    <label className="block text-sm">Получател за преглед<select className={field} value={previewShop} onChange={e => { setPreviewShop(e.target.value); setHtml('') }}>
      <option value="">Първият избран</option>{data?.audience.filter(a => selected.includes(a.shop_id)).map(a => <option key={a.shop_id} value={a.shop_id}>{a.name}</option>)}
    </select></label>
    <div className="flex flex-wrap gap-2"><button className={btn} disabled={busy || !valid} onClick={() => submit('preview')}>Персонализиран преглед</button>
      <button className={btn} disabled={busy || !valid} onClick={() => submit('test')}>Тест до администратора</button>
      <button className={btn} disabled={busy || !valid || !html} onClick={() => submit('draft')}>Запази нова версия</button></div>
    {html && <EmailPreview html={html} title="Персонализиран преглед" />}
    {status && <p role="status">{status}</p>}
    <h3 className="font-semibold">История и доставки</h3>
    {data?.versions.map(v => <article key={v.id} className="rounded border border-line p-3 text-sm">
      <p>{v.subject} · {v.start} – {v.end} · {v.state} · {v.count}</p>
      <p>Изпратени {v.delivery.sent} · Доставени {v.delivery.delivered} · Неуспешни {v.delivery.failed}</p>
      {v.managed && v.state === 'draft' && <button className={btn} disabled={busy} onClick={() => submit('approve',v.id)}>Одобри версията</button>}
      {v.managed && v.state === 'approved' && <button className={btn} disabled={busy || !data.sendingReady} onClick={() => submit('queue',v.id)}>Официално изпращане</button>}
    </article>)}
  </section>
}
