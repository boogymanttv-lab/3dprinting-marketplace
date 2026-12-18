'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Search } from 'lucide-react'
import type { SearchHit } from '@/lib/public-search'
import { trackCatalogSelection } from '@/lib/analytics'

interface Props {
  defaultValue?: string
  autoFocus?: boolean
  onNavigate?: () => void
  size?: 'md' | 'lg'
  inlineSuggestions?: boolean
}
const labels = { listing: 'Обява или услуга', store: 'Магазин', category: 'Категория' }

export function SearchBar({ defaultValue = '', autoFocus, onNavigate, size = 'md', inlineSuggestions }: Props) {
  const router = useRouter()
  const [query, setQuery] = useState(defaultValue)
  const [hits, setHits] = useState<SearchHit[]>([])
  const [open, setOpen] = useState(false)
  const [selected, setSelected] = useState(-1)
  const input = useRef<HTMLInputElement>(null)
  const wrapper = useRef<HTMLDivElement>(null)
  const id = useId()
  useEffect(() => {
    const q = query.trim()
    if (q.length < 3 || q.length > 120) return
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const response = await fetch('/api/search?q=' + encodeURIComponent(q), { signal: controller.signal })
        if (!response.ok) return
        const data = await response.json() as { hits: SearchHit[] }
        if (controller.signal.aborted) return
        setHits(data.hits ?? [])
        setSelected(-1)
        setOpen(document.activeElement === input.current)
      } catch { /* An interrupted suggestion request leaves full search available. */ }
    }, 250)
    return () => { clearTimeout(timer); controller.abort() }
  }, [query])
  useEffect(() => {
    const close = (e: MouseEvent) => { if (!wrapper.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [])
  function navigate(hit: SearchHit) {
    if (hit.kind === 'listing') trackCatalogSelection('search_suggestions', hit.id, selected >= 0 ? selected : undefined)
    setOpen(false); onNavigate?.(); router.push(hit.href)
  }
  function submit() {
    if (!query.trim()) return
    setOpen(false); onNavigate?.(); router.push('/search?q=' + encodeURIComponent(query.trim().slice(0,120)))
  }
  return <div ref={wrapper} className="relative w-full">
    <form role="search" onSubmit={e => { e.preventDefault(); submit() }}
      className={'flex items-center gap-2 rounded-lg border border-line-strong bg-white pl-4 shadow-xs focus-within:ring-4 focus-within:ring-gold/15 ' + (size === 'lg' ? 'h-14' : 'h-12')}>
      <Search size={18} className="shrink-0 text-muted" aria-hidden="true" />
      <input ref={input} value={query} maxLength={120} onChange={e => { setQuery(e.target.value); setHits([]); setOpen(false); setSelected(-1) }}
        onFocus={() => setOpen(hits.length > 0)} data-autofocus={autoFocus || undefined}
        placeholder="Търси услуги, продукти, модели…" autoComplete="off" role="combobox"
        aria-label="Търсене" aria-expanded={open && hits.length > 0} aria-controls={id}
        aria-activedescendant={selected >= 0 ? id + '-' + selected : undefined}
        onKeyDown={e => {
          if (e.key === 'Escape') { setOpen(false); setSelected(-1) }
          if (open && hits.length && e.key === 'ArrowDown') { e.preventDefault(); setSelected(s => Math.min(s+1,hits.length-1)) }
          if (open && hits.length && e.key === 'ArrowUp') { e.preventDefault(); setSelected(s => Math.max(s-1,-1)) }
          if (open && selected >= 0 && e.key === 'Enter' && hits[selected]) { e.preventDefault(); navigate(hits[selected]) }
        }}
        className="h-full min-w-0 flex-1 bg-transparent text-[15px] outline-none" />
      <button type="submit" className="mr-1 rounded-lg bg-gold px-5 py-2.5 text-sm font-semibold text-white hover:bg-gold-hover">Търси</button>
    </form>
    {open && hits.length > 0 && <div id={id} role="listbox" className={inlineSuggestions
      ? 'mt-2 max-h-[50vh] overflow-y-auto rounded-xl border border-line bg-white'
      : 'absolute left-0 right-0 top-full z-50 mt-2 max-h-[60vh] overflow-y-auto rounded-xl border border-line bg-white shadow-overlay'}>
      {hits.map((hit,i) => <button key={hit.kind + hit.id} id={id+'-'+i} role="option" aria-selected={selected === i} type="button"
        onMouseDown={e => e.preventDefault()} onClick={() => navigate(hit)} onMouseEnter={() => setSelected(i)}
        className={'flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm ' + (selected === i ? 'bg-subtle' : '')}>
        <span className="flex-1 font-medium">{hit.label}</span><span className="text-xs text-muted">{labels[hit.kind]}</span>
      </button>)}
      <button type="button" onClick={submit} className="w-full border-t border-line px-4 py-3 text-left text-sm font-semibold">Всички резултати</button>
    </div>}
  </div>
}
