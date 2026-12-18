'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { MailFields, TemplatePicker } from './EmailEditor'

type Audience = 'all' | 'sellers' | 'buyers'
type Row = { id: string; email: string | null; seller: boolean }
type Data = { list: { count: number; rows: Row[] }; notices: { id: string; subject: string; reason: string; created_at: string; pending: number; sent: number; failed: number }[];
  announcements: { id: string; request_key: string; title: string; body: string; published_at: string | null }[]; queueEnabled: boolean }
const btn = 'rounded-lg border border-line-strong px-3 py-2 text-sm disabled:opacity-50'
const field = 'block w-full rounded-lg border border-line p-2 text-sm'
const labels: Record<Audience,string> = { all: 'Всички регистрирани', sellers: 'Производители', buyers: 'Без магазин' }

export function CommunicationComposer() {
  const router = useRouter()
  const [mode, setMode] = useState<'service'|'announcement'>('service')
  const [audience, setAudience] = useState<Audience>('all')
  const [offset, setOffset] = useState(0)
  const [selected, setSelected] = useState<string[]>([])
  const [data, setData] = useState<Data | null>(null)
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [reason, setReason] = useState('')
  const [justification, setJustification] = useState('')
  const [necessary, setNecessary] = useState(false)
  const [onlySelected, setOnlySelected] = useState(false)
  const [preview, setPreview] = useState(false)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const key = useRef<string | null>(null)
  const [reload, setReload] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    fetch(`/api/admin/communications?audience=${audience}&offset=${offset}`, { signal: controller.signal, cache: 'no-store' })
      .then(async r => { if (!r.ok) throw Error(); return r.json() })
      .then((d: Data) => { if (!controller.signal.aborted) setData(d) })
      .catch(() => { if (!controller.signal.aborted) setMessage('Списъците не са достъпни.') })
    return () => controller.abort()
  }, [audience,offset,reload])
  async function submit(action: 'service_queue'|'announcement_draft'|'announcement_publish') {
    if (!title.trim() || !body.trim()) { setMessage('Попълни заглавие и текст.'); return }
    if (action === 'service_queue' && (!necessary || !reason || justification.trim().length < 10 || (onlySelected && !selected.length))) {
      setMessage('Потвърди необходимостта и обхвата.'); return
    }
    if (action !== 'announcement_draft' && !confirm(action === 'service_queue' ? 'Потвърждаваш ли служебната опашка за засегнатите потребители?' : 'Да публикувам ли съобщението в профилите?')) return
    setBusy(true); setMessage('')
    try {
      key.current ??= crypto.randomUUID()
      const r = await fetch('/api/admin/communications', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, key: key.current, title, body, reason, justification, necessary,
          audience: onlySelected ? 'selected' : audience, users: selected, expectedCount: onlySelected ? selected.length : data?.list.count }) })
      const d = await r.json()
      if (!r.ok) { setMessage(d.error ?? 'Действието не успя.'); return }
      setMessage(action === 'service_queue' ? `Добавени в служебната опашка: ${d.count}.` : action === 'announcement_draft' ? 'Черновата е запазена.' : 'Съобщението е публикувано в платформата.')
      if (action !== 'announcement_draft') { key.current = null; setTitle(''); setBody(''); setNecessary(false); setJustification('') }
      setReload(n => n+1); router.refresh()
    } catch { setMessage('Действието не успя.') } finally { setBusy(false) }
  }
  function changeMode(value: 'service'|'announcement') {
    setMode(value); key.current = null; setTitle(''); setBody(''); setPreview(false); setMessage('')
  }
  return <section className="space-y-4 rounded-2xl border border-line p-5">
    <div className="flex flex-wrap gap-2"><button className={btn} aria-pressed={mode === 'service'} onClick={() => changeMode('service')}>Служебно уведомление</button>
      <button className={btn} aria-pressed={mode === 'announcement'} onClick={() => changeMode('announcement')}>Съобщение в платформата</button></div>
    {mode === 'service' ? <>
      <p className="text-sm text-muted">Само за необходима информация по сигурността, профила или предоставяната услуга. За нови функции използвай съобщение в платформата или маркетингова кампания с валидно съгласие.</p>
      <label className="block text-sm">Основание<select className={field} value={reason} onChange={e => setReason(e.target.value)}>
        <option value="">Избери основание</option><option value="security_incident">Сигурност</option><option value="required_account_change">Необходима промяна по профила</option><option value="service_interruption">Прекъсване или промяна на услугата</option>
      </select></label>
      <label className="block text-sm">Вътрешна обосновка и засегнати потребители<textarea className={field} maxLength={1000} value={justification} onChange={e => setJustification(e.target.value)} /></label>
      <div className="space-y-2"><p className="font-medium">Регистрирани потребители</p>
        <div className="flex flex-wrap gap-2">{(Object.keys(labels) as Audience[]).map(a => <button key={a} className={btn} aria-pressed={a === audience}
          onClick={() => { setAudience(a); setOffset(0); setData(null); setSelected([]) }}>{labels[a]}</button>)}</div>
        <label className="flex gap-2 text-sm"><input type="checkbox" checked={onlySelected} onChange={e => setOnlySelected(e.target.checked)} />Само избраните потребители ({selected.length})</label>
        <p className="text-sm text-muted">Общо: {data?.list.count ?? '…'}. За изпращане се включват само потвърдени имейли.</p>
        <div className="max-h-44 overflow-auto">{data?.list.rows.map(r => <label key={r.id} className="flex gap-2 text-sm">
          <input type="checkbox" checked={selected.includes(r.id)} onChange={e => setSelected(old => e.target.checked ? [...old,r.id] : old.filter(id => id !== r.id))} />
          {r.email ?? 'Без имейл'} · {r.seller ? 'Производител' : 'Без магазин'}</label>)}</div>
        <div className="flex gap-2"><button className={btn} disabled={!offset} onClick={() => { setOffset(Math.max(0,offset-50)); setData(null) }}>Назад</button>
          <button className={btn} disabled={!data || offset+50>=data.list.count} onClick={() => { setOffset(offset+50); setData(null) }}>Напред</button></div>
      </div>
    </> : <p className="text-sm text-muted">Публикува се в известията на всички влезли потребители. Не се изпраща имейл.</p>}
    {mode === 'service' && <TemplatePicker category="service" subject={title} body={body} apply={(s,b) => { setTitle(s); setBody(b); setPreview(false) }} />}
    {mode === 'service' ? <MailFields subject={title} body={body} setSubject={setTitle} setBody={setBody} onPreview={setPreview} /> :
      <><label className="block text-sm">Заглавие<input className={field} maxLength={150} value={title} onChange={e => { setTitle(e.target.value); setPreview(false) }} /></label>
        <label className="block text-sm">Текст<textarea className={field} rows={6} maxLength={12000} value={body} onChange={e => { setBody(e.target.value); setPreview(false) }} /></label>
        <button type="button" className={btn} onClick={() => setPreview(!preview)}>{preview ? 'Скрий прегледа' : 'Преглед'}</button>
        {preview && <article className="rounded border border-line p-3"><strong>{title}</strong><p className="whitespace-pre-wrap">{body}</p></article>}</>}
    {mode === 'service' && <button className={btn} disabled={busy || !title.trim() || !body.trim()} onClick={async () => {
      if (!confirm('Изпрати тест само до текущия администратор?')) return
      setBusy(true); setMessage('')
      try {
        const r = await fetch('/api/admin/email-test', { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ subject: title, body, key: crypto.randomUUID() }) })
        setMessage(r.ok ? 'Тестът е изпратен.' : 'Тестът е недостъпен или непотвърден.')
      } catch { setMessage('Резултатът е непотвърден.') } finally { setBusy(false) }
    }}>Тест до администратора</button>}
    {mode === 'service' ? <>
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={necessary} onChange={e => setNecessary(e.target.checked)} />
        Потвърждавам, че съобщението е необходимо за избраните получатели и не е маркетинг.</label>
      <button className={btn} disabled={busy || !data?.queueEnabled || !preview} onClick={() => submit('service_queue')}>Добави в служебната опашка</button>
      {!data?.queueEnabled && <p className="text-sm text-muted">Изпращането изисква конфигурирани Resend и защитен scheduler.</p>}
    </> : <div className="flex gap-2"><button className={btn} disabled={busy} onClick={() => submit('announcement_draft')}>Запази чернова</button>
      <button className={btn} disabled={busy || !preview} onClick={() => submit('announcement_publish')}>Публикувай</button></div>}
    {message && <p role="status">{message}</p>}
    <details><summary className="font-medium">История на служебните и платформените съобщения</summary>
      <ul className="space-y-2 text-sm">{data?.notices.map(n => <li key={n.id}>{n.subject} · {n.reason} · {new Date(n.created_at).toLocaleDateString('bg-BG')} · Чакащи {n.pending} · Изпратени {n.sent} · Неуспешни {n.failed}</li>)}
        {data?.announcements.map(n => <li key={n.id}>{n.title} · {n.published_at ? 'Публикувано' : 'Чернова'}{' '}
          {!n.published_at && <button className="underline" onClick={() => { changeMode('announcement'); key.current=n.request_key; setTitle(n.title); setBody(n.body) }}>Редактирай</button>}</li>)}</ul>
    </details>
  </section>
}
