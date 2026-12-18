'use client'
import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { MailFields, TemplatePicker } from './EmailEditor'

export type Recipient = { id: string; email: string }
type Audience = 'all' | 'sellers' | 'buyers' | 'selected'
export type Campaign = { id: string; subject: string; body: string; audience: Audience; selected_ids: string[];
  state: 'draft' | 'queued'; created_at: string; stats: Record<string, number> }
type Props = { recipients: Recipient[]; sellerIds: string[]; buyerIds: string[]; history: Campaign[]; ready: boolean; queueEnabled: boolean }

export function EmailComposer({ recipients, sellerIds, buyerIds, history, ready, queueEnabled }: Props) {
  const router = useRouter()
  const [audience, setAudience] = useState<Audience>('all')
  const [selected, setSelected] = useState<string[]>([])
  const [subject, setSubject] = useState('')
  const [message, setMessage] = useState('')
  const [draftId, setDraftId] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState('')
  const key = useRef<string | null>(null)
  const count = audience === 'all' ? recipients.length : audience === 'sellers' ? sellerIds.length :
    audience === 'buyers' ? buyerIds.length : recipients.filter(r => selected.includes(r.id)).length
  function reuse(c: Campaign, edit: boolean) {
    setSubject(c.subject); setMessage(c.body); setAudience(c.audience); setSelected(c.selected_ids ?? [])
    setDraftId(edit && c.state === 'draft' ? c.id : null); key.current = null
    setResult('')
  }
  async function submit(action: 'test' | 'draft' | 'queue') {
    if (!subject.trim() || !message.trim()) { setResult('Попълни тема и съобщение.'); return }
    if (action === 'queue' && !confirm('Да добавя ли ' + count + ' получатели в опашката?')) return
    setLoading(true); setResult('')
    try {
      if (!key.current) key.current = crypto.randomUUID()
      const response = await fetch(action === 'test' ? '/api/admin/email-test' : '/api/admin/email', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(action === 'test' ? { key: key.current, subject, body: message } : { action, key: key.current, id: draftId, subject, message, audience, selected, expectedCount: count }) })
      const data = await response.json()
      if (!response.ok) { setResult(data.error || 'Действието е неуспешно.'); return }
      if (action === 'test') setResult('Тестовото съобщение е изпратено.')
      else {
        setResult(action === 'draft' ? 'Черновата е запазена.' : 'Кампанията е добавена в опашката.')
        setDraftId(action === 'draft' ? data.id : null); key.current = null
        if (action === 'queue') { setSubject(''); setMessage(''); setSelected([]) }
        router.refresh()
      }
    } catch { setResult('Възникна грешка. Опитай отново.') } finally { setLoading(false) }
  }
  return <div className="space-y-6">
    <div className="rounded-2xl border p-5 space-y-4 max-w-3xl bg-white border-line">
      <div className="flex flex-wrap gap-2">
        {([['all', 'Всички'], ['sellers', 'Производители'], ['buyers', 'Без магазин'], ['selected', 'Избрани']] as const).map(([v, label]) =>
          <button type="button" key={v} aria-pressed={audience === v} onClick={() => setAudience(v)}
            className={'rounded-lg border px-3 py-2 text-sm ' + (audience === v ? 'border-accent text-accent' : 'border-line')}>{label}</button>)}
      </div>
      {audience === 'selected' && <div className="max-h-48 overflow-auto space-y-1">
        {recipients.map(r => <label key={r.id} className="flex gap-2 text-sm"><input type="checkbox" checked={selected.includes(r.id)}
          onChange={e => setSelected(old => e.target.checked ? [...old, r.id] : old.filter(id => id !== r.id))} />{r.email}</label>)}
      </div>}
      <TemplatePicker category="marketing" subject={subject} body={message} apply={(s,b) => { setSubject(s); setMessage(b); key.current = null }} />
      <MailFields subject={subject} body={message} setSubject={setSubject} setBody={setMessage} />
      <div className="flex flex-wrap gap-2">
        <button disabled={loading} onClick={() => submit('test')} className="rounded border border-line px-3 py-2">Тест до мен</button>
        <button disabled={loading || !ready} onClick={() => submit('draft')} className="rounded border border-line px-3 py-2">Запази чернова</button>
        <button disabled={loading || !ready || !queueEnabled || !count} onClick={() => submit('queue')}
          className="rounded border border-line px-3 py-2">Изпрати до {count}</button>
      </div>
      {!queueEnabled && <p className="text-xs text-muted">Изпращането изчаква активиране на маркетинговата опашка и бюджета.</p>}
      {result && <p role="status" className="text-sm">{result}</p>}
    </div>
    <section className="space-y-3"><h2 className="font-semibold">История на кампаниите</h2>
      {!history.length && <p className="text-sm text-muted">Няма запазени кампании.</p>}
      {history.map(c => <article key={c.id} className="rounded-xl border border-line p-3">
        <p className="font-semibold">{c.subject} · {c.state === 'draft' ? 'Чернова' : 'Кампания'}</p>
        {c.state === 'queued' && <p className="text-xs text-muted">Чакащи: {c.stats.pending ?? 0} · Изпратени: {c.stats.sent ?? 0} ·
          Доставени: {c.stats.delivered ?? 0} · Недоставени: {c.stats.bounced ?? 0} · Неуспешни/неясни: {c.stats.failed ?? 0} ·
          Пропуснати: {c.stats.skipped ?? 0} · Отписани след създаването: {c.stats.unsubscribed ?? 0}. При липса на събитие доставката чака потвърждение.</p>}
        <button className="mt-2 text-sm underline" onClick={() => reuse(c, c.state === 'draft')}>
          {c.state === 'draft' ? 'Редактирай' : 'Използвай като чернова'}</button>
      </article>)}
    </section>
  </div>
}
