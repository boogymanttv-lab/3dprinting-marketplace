'use client'

import { useEffect, useRef, useState } from 'react'
import { brandedMail } from '@/lib/email-composition'
import { renderCampaignBody } from '@/lib/marketing-content'
import { CAMPAIGN_BODY_LIMIT, CAMPAIGN_SUBJECT_LIMIT } from '@/lib/marketing-content'

type Category = 'service' | 'contract' | 'marketing'
type Template = { id: string; name: string; category: Category; subject: string; body: string }
const btn = 'rounded-lg border border-line-strong px-3 py-2 text-sm disabled:opacity-50'
const field = 'block w-full rounded-lg border border-line p-2 text-sm'

export function TemplatePicker({ category, subject, body, apply }: {
  category: Category; subject: string; body: string; apply: (subject: string, body: string) => void
}) {
  const [templates, setTemplates] = useState<Template[]>([])
  const [name, setName] = useState('')
  const [status, setStatus] = useState('')
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    fetch('/api/admin/email-templates', { cache: 'no-store', signal: controller.signal }).then(r => r.ok ? r.json() : null)
      .then(d => { if (!controller.signal.aborted) setTemplates(d?.templates ?? []) }).catch(() => {})
    return () => controller.abort()
  }, [revision])
  async function save() {
    if (!name.trim() || !subject.trim() || !body.trim()) { setStatus('Попълни име, тема и текст.'); return }
    try {
      const r = await fetch('/api/admin/email-templates', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, category, subject, body }) })
      if (!r.ok) throw Error()
      setName(''); setStatus('Шаблонът е запазен.'); setRevision(n => n+1)
    } catch { setStatus('Шаблонът не можа да бъде запазен.') }
  }
  return <details className="space-y-2 rounded-lg border border-line p-3"><summary className="cursor-pointer text-sm font-medium">Запазени шаблони</summary>
    <select className={field} value="" onChange={e => { const t = templates.find(x => x.id === e.target.value); if (t) apply(t.subject,t.body) }}>
      <option value="">Избери шаблон</option>{templates.filter(t => t.category === category).map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
    </select>
    <div className="flex gap-2"><input className={field} placeholder="Име на шаблона" maxLength={150} value={name} onChange={e => setName(e.target.value)} />
      <button type="button" className={btn} onClick={save}>Запази</button></div>
    {status && <p role="status" className="text-sm">{status}</p>}
  </details>
}

// The editor stores the same restricted formatting syntax used by the mail renderer.
function editorText(root: HTMLElement): string {
  function visit(node: Node): string {
    if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? ''
    if (!(node instanceof HTMLElement)) return ''
    const content = [...node.childNodes].map(visit).join('')
    switch (node.tagName) {
      case 'BR': return '\n'
      case 'STRONG': case 'B': return '**' + content + '**'
      case 'H1': case 'H2': case 'H3': return '\n## ' + content + '\n'
      case 'LI': return '- ' + content.trim() + '\n'
      case 'UL': case 'OL': return '\n' + content + '\n'
      case 'A': {
        const href = node.getAttribute('href') ?? ''
        return /^https:\/\//i.test(href) ? '[' + content + '](' + href + ')' : content
      }
      case 'P': case 'DIV': return content + '\n\n'
      default: return content
    }
  }
  return [...root.childNodes].map(visit).join('').replace(/\n{3,}/g, '\n\n').trim().slice(0, CAMPAIGN_BODY_LIMIT)
}

export function MailFields({ subject, body, setSubject, setBody, previewBody, onPreview }: {
  subject: string; body: string; setSubject: (s: string) => void; setBody: (s: string) => void; previewBody?: string; onPreview?: (shown: boolean) => void
}) {
  const fieldRef = useRef<HTMLTextAreaElement>(null)
  const visualRef = useRef<HTMLDivElement>(null)
  const [visual, setVisual] = useState(true)
  const [preview, setPreview] = useState(false)
  useEffect(() => {
    const el = visualRef.current
    if (el && document.activeElement !== el) el.innerHTML = renderCampaignBody(body, process.env.NEXT_PUBLIC_SUPABASE_URL)
  }, [body, visual])
  function updateBody(value: string) { setBody(value); setPreview(false); onPreview?.(false) }
  function updateSubject(value: string) { setSubject(value); setPreview(false); onPreview?.(false) }
  function format(kind: 'heading'|'bold'|'list'|'link') {
    if (visual && visualRef.current) {
      const el = visualRef.current
      el.focus()
      if (kind === 'heading') document.execCommand('formatBlock', false, 'h3')
      if (kind === 'bold') document.execCommand('bold')
      if (kind === 'list') document.execCommand('insertUnorderedList')
      if (kind === 'link') {
        const url = window.prompt('HTTPS адрес')
        if (url && /^https:\/\/[^\s]+$/i.test(url)) document.execCommand('createLink', false, url)
      }
      updateBody(editorText(el))
      return
    }
    const el = fieldRef.current
    if (!el) return
    const a = el.selectionStart, b = el.selectionEnd
    const marks = { heading: ['## ',''], bold: ['**','**'], list: ['- ',''], link: ['[','](https://)'] }
    const [before,after] = marks[kind]
    const next = body.slice(0,a) + before + body.slice(a,b) + after + body.slice(b)
    if (next.length > CAMPAIGN_BODY_LIMIT) return
    updateBody(next)
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(a+before.length,b+before.length) })
  }
  return <div className="space-y-3">
    <label className="block text-sm">Тема<input className={field} maxLength={CAMPAIGN_SUBJECT_LIMIT} value={subject} onChange={e => updateSubject(e.target.value)} /></label>
    <div className="flex flex-wrap gap-2">
      {([['heading','Заглавие'],['bold','Удебеляване'],['list','Списък'],['link','Връзка']] as const).map(([kind,label]) =>
        <button key={kind} type="button" className={btn} onMouseDown={e => e.preventDefault()} onClick={() => format(kind)}>{label}</button>)}
      <button type="button" className={btn} onClick={() => setVisual(!visual)}>{visual ? 'Текстов режим' : 'Визуален редактор'}</button>
    </div>
    {visual ? <div ref={visualRef} role="textbox" aria-label="Съдържание на имейла" aria-multiline="true" contentEditable suppressContentEditableWarning
      className="min-h-48 rounded-lg border border-line p-3 text-sm"
      onInput={() => { if (visualRef.current) updateBody(editorText(visualRef.current)) }}
      onPaste={e => { e.preventDefault(); document.execCommand('insertText', false, e.clipboardData.getData('text/plain')) }}
      onDrop={e => e.preventDefault()} /> :
      <label className="block text-sm">Съдържание<textarea ref={fieldRef} className={field} rows={10} maxLength={CAMPAIGN_BODY_LIMIT} value={body} onChange={e => updateBody(e.target.value)} /></label>}
    <button type="button" className={btn} aria-expanded={preview} onClick={() => { setPreview(!preview); onPreview?.(!preview) }}>{preview ? 'Скрий прегледа' : 'Преглед'}</button>
    {preview && <iframe title="Преглед на имейла" sandbox="" className="h-96 w-full rounded border border-line" srcDoc={brandedMail(subject, previewBody ?? body)} />}
  </div>
}
