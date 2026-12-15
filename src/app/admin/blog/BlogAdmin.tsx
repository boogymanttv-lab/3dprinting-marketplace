'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'

export interface PostRow {
  id: string
  slug: string
  title: string
  excerpt: string
  content: string
  cover_url: string | null
  is_published: boolean
  published_at: string
}

interface Form {
  id: string | null
  title: string
  slug: string
  excerpt: string
  content: string
  cover_url: string
  is_published: boolean
  published_at: string // yyyy-mm-dd
}

const EMPTY: Form = {
  id: null, title: '', slug: '', excerpt: '', content: '', cover_url: '',
  is_published: true, published_at: new Date().toISOString().slice(0, 10),
}

export function BlogAdmin({ posts }: { posts: PostRow[] }) {
  const router = useRouter()
  const [form, setForm] = useState<Form | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const inputStyle = { background: 'var(--bg2)', border: '1px solid var(--border)', color: 'var(--text)' }
  const labelStyle = { color: 'var(--muted)' }

  function edit(p: PostRow) {
    setMsg(null)
    setForm({
      id: p.id, title: p.title, slug: p.slug, excerpt: p.excerpt, content: p.content,
      cover_url: p.cover_url ?? '', is_published: p.is_published, published_at: p.published_at.slice(0, 10),
    })
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  async function save() {
    if (!form) return
    setBusy(true); setMsg(null)
    const res = await fetch('/api/admin/blog', {
      method: form.id ? 'PATCH' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(form),
    })
    const data = await res.json().catch(() => ({}))
    setBusy(false)
    if (!res.ok) { setMsg({ ok: false, text: data.error || 'Грешка при запис.' }); return }
    setMsg({ ok: true, text: 'Запазено.' })
    setForm(null)
    router.refresh()
  }

  async function remove(p: PostRow) {
    if (!confirm(`Да изтрия ли „${p.title}“? Това не може да се върне.`)) return
    const res = await fetch('/api/admin/blog', {
      method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: p.id }),
    })
    if (res.ok) router.refresh()
    else setMsg({ ok: false, text: 'Грешка при изтриване.' })
  }

  return (
    <div className="space-y-6">
      {msg && (
        <p className="text-sm rounded-xl px-4 py-3"
          style={{ background: msg.ok ? 'rgba(34,197,94,0.1)' : 'rgba(239,68,68,0.08)', color: msg.ok ? 'var(--green)' : 'var(--danger)' }}>
          {msg.text}
        </p>
      )}

      {!form && (
        <button onClick={() => { setMsg(null); setForm({ ...EMPTY }) }}
          className="text-sm font-bold px-5 py-2.5 rounded-xl"
          style={{ background: 'var(--accent)', color: 'var(--on-accent)', border: 'none', cursor: 'pointer' }}>
          Нова статия
        </button>
      )}

      {form && (
        <div className="rounded-2xl border p-5 space-y-4" style={{ background: 'var(--card)', borderColor: 'var(--accent)' }}>
          <p className="font-bold">{form.id ? 'Редакция на статия' : 'Нова статия'}</p>

          <label className="block text-xs" style={labelStyle}>
            <span className="block mb-1.5">Заглавие *</span>
            <input value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} maxLength={200}
              className="w-full text-sm px-3 py-2.5 rounded-lg outline-none" style={inputStyle} />
          </label>

          <label className="block text-xs" style={labelStyle}>
            <span className="block mb-1.5">Адрес (slug) — остави празно, за да се генерира от заглавието</span>
            <input value={form.slug} onChange={e => setForm({ ...form, slug: e.target.value })} maxLength={80}
              placeholder="napr-kak-da-izbera-printer"
              className="w-full text-sm px-3 py-2.5 rounded-lg outline-none" style={inputStyle} />
          </label>

          <label className="block text-xs" style={labelStyle}>
            <span className="block mb-1.5">Кратко описание (за Google и за списъка) *  <span>{form.excerpt.length}/160 препоръчително</span></span>
            <textarea value={form.excerpt} onChange={e => setForm({ ...form, excerpt: e.target.value })} rows={2} maxLength={400}
              className="w-full text-sm px-3 py-2.5 rounded-lg outline-none resize-y" style={inputStyle} />
          </label>

          <label className="block text-xs" style={labelStyle}>
            <span className="block mb-1.5">Снимка (линк https://..., по желание)</span>
            <input value={form.cover_url} onChange={e => setForm({ ...form, cover_url: e.target.value })}
              className="w-full text-sm px-3 py-2.5 rounded-lg outline-none" style={inputStyle} />
          </label>

          <label className="block text-xs" style={labelStyle}>
            <span className="block mb-1.5">Съдържание *</span>
            <textarea value={form.content} onChange={e => setForm({ ...form, content: e.target.value })} rows={20}
              className="w-full text-sm px-3 py-2.5 rounded-lg outline-none resize-y font-mono" style={inputStyle} />
          </label>
          <p className="text-xs" style={labelStyle}>
            Формат: <code>## Заглавие</code>, <code>### Подзаглавие</code>, ред с <code>- </code> за списък, <code>1. </code> за номериран списък,
            празен ред между абзаците, <code>**удебелено**</code>, <code>[текст](/stores)</code> за линк. Добавяй вътрешни линкове към
            категории и магазини — помага за SEO.
          </p>

          <div className="flex gap-4 flex-wrap items-end">
            <label className="block text-xs" style={labelStyle}>
              <span className="block mb-1.5">Дата на публикуване</span>
              <input type="date" value={form.published_at} onChange={e => setForm({ ...form, published_at: e.target.value })}
                className="text-sm px-3 py-2.5 rounded-lg outline-none" style={inputStyle} />
            </label>
            <label className="flex items-center gap-2 text-sm pb-2.5 cursor-pointer">
              <input type="checkbox" className="accent-orange-500" checked={form.is_published}
                onChange={e => setForm({ ...form, is_published: e.target.checked })} />
              Публикувана (иначе е чернова)
            </label>
          </div>

          <div className="flex gap-2">
            <button onClick={save} disabled={busy}
              className="text-sm font-bold px-5 py-2.5 rounded-xl"
              style={{ background: 'var(--accent)', color: 'var(--on-accent)', border: 'none', opacity: busy ? 0.6 : 1 }}>
              {busy ? 'Запис...' : 'Запази'}
            </button>
            <button onClick={() => setForm(null)} className="text-sm px-4 py-2.5 rounded-xl"
              style={{ border: '1px solid var(--border)', color: 'var(--muted)', background: 'transparent' }}>
              Отказ
            </button>
          </div>
        </div>
      )}

      <div className="rounded-2xl border divide-y overflow-hidden" style={{ background: 'var(--card)', borderColor: 'var(--border)' }}>
        {posts.length === 0 && <p className="p-5 text-sm" style={labelStyle}>Още няма статии.</p>}
        {posts.map(p => (
          <div key={p.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm flex-wrap">
            <div className="min-w-0">
              <p className="font-semibold truncate">{p.title}</p>
              <p className="text-xs" style={labelStyle}>
                /blog/{p.slug} · {new Date(p.published_at).toLocaleDateString('bg-BG')} ·{' '}
                <span style={{ color: p.is_published ? 'var(--success)' : 'var(--warning)' }}>{p.is_published ? 'Публикувана' : 'Чернова'}</span>
              </p>
            </div>
            <div className="flex gap-2 items-center">
              {p.is_published && (
                <Link href={`/blog/${p.slug}`} target="_blank" className="text-xs font-semibold" style={{ color: 'var(--muted)' }}>Виж</Link>
              )}
              <button onClick={() => edit(p)} className="text-xs font-semibold px-3 py-1.5 rounded-lg"
                style={{ border: '1px solid var(--border)', color: 'var(--text)', background: 'transparent', cursor: 'pointer' }}>Редактирай</button>
              <button onClick={() => remove(p)} className="text-xs font-semibold px-3 py-1.5 rounded-lg"
                style={{ border: '1px solid rgba(239,68,68,0.4)', color: 'var(--danger)', background: 'transparent', cursor: 'pointer' }}>Изтрий</button>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
