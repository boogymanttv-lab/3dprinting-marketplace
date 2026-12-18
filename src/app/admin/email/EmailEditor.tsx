'use client'

import { useEffect, useRef, useState } from 'react'
import { CAMPAIGN_BODY_LIMIT, CAMPAIGN_SUBJECT_LIMIT, EMAIL_HTML_PREFIX, escapeCampaignText } from '@/lib/marketing-content'

type Category = 'service' | 'contract' | 'marketing'
type Template = { id: string; name: string; category: Category; subject: string; body: string }
const btn = 'rounded-md border border-line-strong bg-white px-3 py-2 text-sm hover:border-accent disabled:opacity-50'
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


type PreviewResult = { body: string; fragment: string; html: string }

async function renderPreview(subject: string, body: string): Promise<PreviewResult> {
  const r = await fetch('/api/admin/email-preview', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ subject, body }), cache: 'no-store' })
  if (!r.ok) throw Error('Прегледът е недостъпен.')
  return r.json()
}

export function EmailPreview({ html, title = 'Преглед на имейла' }: { html: string; title?: string }) {
  const [size, setSize] = useState<'desktop'|'mobile'>('desktop')
  return <div className="email-preview space-y-3 rounded-lg border border-line bg-subtle p-3">
    <div className="flex flex-wrap gap-2">
      {(['desktop','mobile'] as const).map(s => <button key={s} type="button" className={btn} aria-pressed={size === s}
        onClick={() => setSize(s)}>{s === 'desktop' ? 'Desktop' : 'Mobile'}</button>)}
    </div>
    <iframe title={title} sandbox="" srcDoc={html} className="mx-auto block h-[480px] w-full rounded border border-line"
      style={{ maxWidth: size === 'desktop' ? 660 : 375 }} />
  </div>
}

export function MailFields({ subject, body, setSubject, setBody, previewBody, onPreview }: {
  subject: string; body: string; setSubject: (s: string) => void; setBody: (s: string) => void; previewBody?: string; onPreview?: (shown: boolean) => void
}) {
  const visualRef = useRef<HTMLDivElement>(null)
  const emitted = useRef<string | null>(null)
  const selection = useRef<Range | null>(null)
  const [mode, setMode] = useState<'visual'|'html'>('visual')
  const [preview, setPreview] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (mode !== 'visual' || (emitted.current === body && visualRef.current?.dataset.loaded === 'true')) return
    const controller = new AbortController()
    const el = visualRef.current
    if (!el) return
    fetch('/api/admin/email-preview', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ subject: '', body }), signal: controller.signal, cache: 'no-store' })
      .then(async r => { if (!r.ok) throw Error(); return r.json() as Promise<PreviewResult> })
      .then(d => { if (!controller.signal.aborted && visualRef.current === el) { el.innerHTML = d.fragment; el.dataset.loaded = 'true'; emitted.current = body } })
      .catch(() => { if (!controller.signal.aborted) setError('Редакторът не можа да зареди съдържанието.') })
    return () => controller.abort()
  }, [body, mode])

  function change(value: string) {
    if (value.length > CAMPAIGN_BODY_LIMIT) { setError('Достигнат е максималният размер на съдържанието.'); return false }
    emitted.current = value
    setBody(value); setPreview(''); onPreview?.(false); setError('')
    return true
  }
  function sync() {
    const el = visualRef.current
    if (!el) return
    const value = EMAIL_HTML_PREFIX + el.innerHTML
    if (!change(value)) {
      emitted.current = null
      renderPreview('', body).then(d => { if (visualRef.current === el) el.innerHTML = d.fragment }).catch(() => {})
    }
  }
  function remember() {
    const s = window.getSelection(), el = visualRef.current
    if (s?.rangeCount && el?.contains(s.anchorNode) && el.contains(s.focusNode)) selection.current = s.getRangeAt(0).cloneRange()
  }
  function restore() {
    const el = visualRef.current
    if (!el) return
    el.focus()
    const s = window.getSelection()
    if (s && selection.current && el.contains(selection.current.commonAncestorContainer)) {
      s.removeAllRanges(); s.addRange(selection.current)
    }
  }
  function command(name: string, value?: string) {
    restore(); document.execCommand(name, false, value); sync(); remember()
  }
  function link(cta: boolean) {
    const url = window.prompt('HTTPS адрес')
    if (!url) return
    try {
      const parsed = new URL(url)
      if (parsed.protocol !== 'https:' || parsed.username || parsed.password) throw Error()
      const label = cta ? window.prompt('Текст на бутона', 'Продължи') : null
      if (cta && label) command('insertHTML', '<p><a data-email-cta="true" href="' + escapeCampaignText(parsed.href) + '">' + escapeCampaignText(label) + '</a></p>')
      else if (!cta) {
        if (selection.current?.collapsed) command('insertHTML', '<a href="' + escapeCampaignText(parsed.href) + '">' + escapeCampaignText(parsed.href) + '</a>')
        else command('createLink', parsed.href)
      }
    } catch { setError('Въведи валиден HTTPS адрес.') }
  }
  async function paste(e: React.ClipboardEvent<HTMLDivElement>) {
    e.preventDefault(); remember()
    const html = e.clipboardData.getData('text/html'), plain = e.clipboardData.getData('text/plain')
    if (!html && !plain) return
    try {
      const d = await renderPreview('', html ? EMAIL_HTML_PREFIX + html : plain)
      command('insertHTML', d.fragment)
    } catch { setError('Поставянето не успя. Опитай отново.') }
  }
  async function switchMode() {
    if (mode === 'visual') {
      setLoading(true)
      try {
        const d = await renderPreview('', body)
        emitted.current = null
        change(EMAIL_HTML_PREFIX + d.fragment)
        setMode('html')
      } catch { setError('HTML режимът е недостъпен.') } finally { setLoading(false) }
    } else {
      setLoading(true)
      try {
        const d = await renderPreview('', body)
        emitted.current = null
        if (change(d.body)) setMode('visual')
      } catch { setError('HTML съдържанието не можа да бъде проверено.') } finally { setLoading(false) }
    }
  }
  async function showPreview() {
    if (preview) { setPreview(''); onPreview?.(false); return }
    setLoading(true); setError('')
    try { const d = await renderPreview(subject, previewBody ?? body); setPreview(d.html); onPreview?.(true) }
    catch { setError('Прегледът не е достъпен.'); onPreview?.(false) } finally { setLoading(false) }
  }
  const commands: [string,string,string?][] = [
    ['Заглавие','formatBlock','h2'],['Подзаглавие','formatBlock','h3'],['Абзац','formatBlock','p'],
    ['B','bold'],['I','italic'],['U','underline'],['• Списък','insertUnorderedList'],['1. Списък','insertOrderedList'],
    ['Ляво','justifyLeft'],['Център','justifyCenter'],['Дясно','justifyRight'],
  ]
  return <div className="space-y-3">
    <label className="block text-sm">Тема<input className={field} maxLength={CAMPAIGN_SUBJECT_LIMIT} value={subject}
      onChange={e => { setSubject(e.target.value); setPreview(''); onPreview?.(false) }} /></label>
    {mode === 'visual' && <div className="email-toolbar flex flex-wrap gap-1.5 rounded-lg border border-line bg-subtle p-2" role="toolbar" aria-label="Форматиране">
      {commands.map(([label,cmd,value]) => <button key={label} type="button" aria-label={({ bold: "Получер", italic: "Курсив", underline: "Подчертан" } as Record<string, string>)[cmd] ?? label} className={btn}
        onMouseDown={e => e.preventDefault()} onClick={() => command(cmd,value)}>{label}</button>)}
      <button type="button" className={btn} onMouseDown={e => e.preventDefault()} onClick={() => link(false)}>Връзка</button>
      <button type="button" className={btn} onMouseDown={e => e.preventDefault()} onClick={() => link(true)}>CTA бутон</button>
      <button type="button" className={btn} onMouseDown={e => e.preventDefault()} onClick={() => command('insertHorizontalRule')}>Разделител</button>
      <button type="button" className={btn} onMouseDown={e => e.preventDefault()} onClick={() => command('formatBlock','blockquote')}>Инфо секция</button>
      <button type="button" className={btn} onMouseDown={e => e.preventDefault()}
        onClick={() => command('insertHTML','<table><thead><tr><th>Заглавие</th><th>Стойност</th></tr></thead><tbody><tr><td>Текст</td><td>Текст</td></tr></tbody></table><p><br></p>')}>Таблица</button>
    </div>}
    {mode === 'visual' ? <div ref={visualRef} role="textbox" aria-label="Съдържание на имейла" aria-multiline="true"
      contentEditable suppressContentEditableWarning className="email-visual min-h-56 rounded-lg border border-line p-4 text-base leading-normal"
      onInput={sync} onKeyUp={remember} onMouseUp={remember} onPaste={paste} onDrop={e => e.preventDefault()} /> :
      <label className="block text-sm">Безопасен HTML<textarea className={field + ' font-mono'} rows={12}
        value={body.startsWith(EMAIL_HTML_PREFIX) ? body.slice(EMAIL_HTML_PREFIX.length) : body}
        onChange={e => change(EMAIL_HTML_PREFIX + e.target.value)} /></label>}
    <div className="flex flex-wrap gap-2">
      <button type="button" className={btn} disabled={loading} onClick={switchMode}>{mode === 'visual' ? 'HTML режим' : 'Визуален редактор'}</button>
      <button type="button" className={btn} disabled={loading} aria-expanded={Boolean(preview)} onClick={showPreview}>{preview ? 'Скрий прегледа' : 'Преглед'}</button>
    </div>
    {error && <p role="status" className="text-sm">{error}</p>}
    {preview && <EmailPreview html={preview} />}
    <style jsx>{' .email-visual :global(p) { margin: 0 0 12px } .email-visual :global(h2) { font-size: 21px; font-weight: bold; margin: 16px 0 8px } .email-visual :global(h3) { font-size: 18px; font-weight: bold; margin: 14px 0 8px } .email-visual :global(ul) { list-style: disc; padding-left: 22px } .email-visual :global(ol) { list-style: decimal; padding-left: 22px } .email-visual :global(table) { border-collapse: collapse; width: 100%; margin: 8px 0 } .email-visual :global(td), .email-visual :global(th) { border: 1px solid #d8d2c5; padding: 6px; text-align: left } .email-visual :global(blockquote) { border-left: 3px solid #7044cf; background: #f4f0ff; padding: 10px; margin: 12px 0 } .email-visual :global(a) { text-decoration: underline; color: #5834b4 } .email-visual :global(a[data-email-cta]) { background: #5834b4; color: white; padding: 8px; text-decoration: none } .email-visual :global(hr) { border-top: 1px solid #d8d2c5; margin: 14px 0 } '}</style>
  </div>
}
