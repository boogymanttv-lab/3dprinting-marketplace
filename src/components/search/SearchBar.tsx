'use client'

import { useState, useEffect, useRef, useCallback, useId } from 'react'
import { useRouter } from 'next/navigation'
import { Search } from 'lucide-react'
import { formatPrice } from '@/lib/utils'
import { trackCatalogSelection } from '@/lib/analytics'

interface Listing { id: string; title: string; price: number; currency: string; images: string[]; shop: { name: string } | null }
interface Category { id: string; name: string; slug: string }
interface Results { listings: Listing[]; categories: Category[] }

interface Props {
  defaultValue?: string
  autoFocus?: boolean
  /** Called after the search navigates (used to close the header search dialog). */
  onNavigate?: () => void
  size?: 'md' | 'lg'
  /** Render suggestions in the flow instead of as a floating panel (inside dialogs). */
  inlineSuggestions?: boolean
}

export function SearchBar({ defaultValue = '', autoFocus, onNavigate, size = 'md', inlineSuggestions }: Props) {
  const router = useRouter()
  const [query, setQuery] = useState(defaultValue)
  const [results, setResults] = useState<Results | null>(null)
  const [open, setOpen] = useState(false)
  const [highlighted, setHighlighted] = useState(-1)
  const inputRef = useRef<HTMLInputElement>(null)
  const wrapperRef = useRef<HTMLDivElement>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const inputId = useId()
  const listId = `${inputId}-suggestions`

  const fetchSuggestions = useCallback(async (q: string) => {
    if (q.length < 3) { setResults(null); setOpen(false); return }
    const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`)
    const data = await res.json()
    const hasResults = data.listings?.length > 0 || data.categories?.length > 0
    setResults(data)
    // Only open for the field the user is typing in, not for a prefilled query on page load.
    setOpen(hasResults && document.activeElement === inputRef.current)
    setHighlighted(-1)
  }, [])

  useEffect(() => {
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => fetchSuggestions(query), 250)
    return () => { if (timerRef.current) clearTimeout(timerRef.current) }
  }, [query, fetchSuggestions])

  // Close on outside click
  useEffect(() => {
    function handler(e: MouseEvent) {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  const allItems = [
    ...(results?.categories ?? []).map(c => ({ type: 'category' as const, ...c })),
    ...(results?.listings ?? []).map(l => ({ type: 'listing' as const, ...l })),
  ]

  function handleKeyDown(e: React.KeyboardEvent) {
    // Enter is handled here (not by the form) and its default is cancelled, so the keypress cannot
    // reach the element that receives focus next (e.g. the header search button after the dialog closes).
    if (e.key === 'Enter') {
      e.preventDefault()
      if (open && highlighted >= 0 && allItems[highlighted]) navigate(allItems[highlighted])
      else submit()
      return
    }
    if (!open) return
    if (e.key === 'ArrowDown') { e.preventDefault(); setHighlighted(h => Math.min(h + 1, allItems.length - 1)) }
    if (e.key === 'ArrowUp') { e.preventDefault(); setHighlighted(h => Math.max(h - 1, -1)) }
    if (e.key === 'Escape') { e.preventDefault(); setOpen(false); setHighlighted(-1) } // first Escape closes suggestions only
  }

  function navigate(item: typeof allItems[0]) {
    setOpen(false)
    onNavigate?.()
    if (item.type === 'category') router.push(`/listings?category=${item.slug}`)
    else {
      trackCatalogSelection('search_suggestions', item.id, results?.listings.findIndex(listing => listing.id === item.id))
      router.push(`/listings/${item.id}`)
    }
  }

  function submit() {
    setOpen(false)
    if (!query.trim()) return
    onNavigate?.()
    router.push(`/listings?q=${encodeURIComponent(query.trim())}`)
  }

  const tall = size === 'lg'

  return (
    <div ref={wrapperRef} className="relative w-full">
      <form
        role="search"
        onSubmit={e => { e.preventDefault(); submit() }}
        className={`flex items-center gap-2 rounded-xl border bg-white pl-4 shadow-xs transition-[border-color,box-shadow] duration-150 focus-within:border-ink focus-within:ring-4 focus-within:ring-gold/15 ${open ? 'border-ink' : 'border-line-strong'} ${tall ? 'h-14 pr-1.5' : 'h-12 pr-1'}`}
      >
        <Search size={18} className="shrink-0 text-muted" aria-hidden="true" />
        <label htmlFor={inputId} className="sr-only">Търси в каталога</label>
        <input
          id={inputId}
          ref={inputRef}
          value={query}
          onChange={e => setQuery(e.target.value)}
          onKeyDown={handleKeyDown}
          onFocus={() => { if (results && query.length >= 3) setOpen(true) }}
          placeholder="Търси изделия, материали, категории…"
          className="h-full min-w-0 flex-1 bg-transparent text-[15px] text-ink outline-none focus-visible:outline-none placeholder:text-muted"
          autoComplete="off"
          data-autofocus={autoFocus || undefined}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
        />
        <button
          type="submit"
          className={`inline-flex shrink-0 items-center justify-center rounded-lg bg-ink px-4 text-sm font-semibold text-white transition-colors hover:bg-ink-soft ${tall ? 'h-11' : 'h-10'}`}
        >
          Търси
        </button>
      </form>

      {/* Dropdown */}
      {open && results && (
        <div
          id={listId}
          className={inlineSuggestions
            ? 'mt-2 max-h-[50vh] overflow-y-auto rounded-xl border border-line bg-white text-left'
            : 'absolute left-0 right-0 top-full z-50 mt-2 overflow-hidden rounded-xl border border-line bg-white text-left shadow-overlay'}
        >
          {/* Categories */}
          {results.categories.length > 0 && (
            <div>
              <p className="px-4 pt-3 pb-1 text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--muted)' }}>
                Категории
              </p>
              {results.categories.map((cat, i) => (
                <button
                  key={cat.id}
                  type="button"
                  onMouseDown={() => navigate({ type: 'category', ...cat })}
                  onMouseEnter={() => setHighlighted(i)}
                  className="w-full text-left px-4 py-2.5 flex items-center gap-3 text-sm transition-colors"
                  style={{
                    background: highlighted === i ? 'var(--bg3)' : 'transparent',
                    border: 'none',
                    cursor: 'pointer',
                    color: 'var(--text)',
                  }}
                >
                  <span className="font-semibold">{cat.name}</span>
                  <span className="text-xs ml-auto" style={{ color: 'var(--muted)' }}>Категория</span>
                </button>
              ))}
            </div>
          )}

          {/* Listings */}
          {results.listings.length > 0 && (
            <div>
              {results.categories.length > 0 && <div className="mx-4 my-1" style={{ borderTop: '1px solid var(--border)' }} />}
              <p className="px-4 pt-2 pb-1 text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--muted)' }}>
                Обяви
              </p>
              {results.listings.map((listing, i) => {
                const idx = results.categories.length + i
                return (
                  <button
                    key={listing.id}
                    type="button"
                    onMouseDown={() => navigate({ type: 'listing', ...listing })}
                    onMouseEnter={() => setHighlighted(idx)}
                    className="w-full text-left px-4 py-2.5 flex items-center gap-3 transition-colors"
                    style={{
                      background: highlighted === idx ? 'var(--bg3)' : 'transparent',
                      border: 'none',
                      cursor: 'pointer',
                    }}
                  >
                    {/* Thumbnail */}
                    <div className="w-9 h-9 rounded-lg overflow-hidden flex-shrink-0 flex items-center justify-center"
                      style={{ background: 'var(--bg3)' }}>
                      {listing.images?.[0]
                        ? <img src={listing.images[0]} alt="" className="w-full h-full object-cover" />
                        : null
                      }
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold truncate" style={{ color: 'var(--text)' }}>
                        {highlight(listing.title, query)}
                      </p>
                      <p className="text-xs" style={{ color: 'var(--muted)' }}>
                        {listing.shop?.name}
                      </p>
                    </div>
                    <span className="text-sm font-black flex-shrink-0" style={{ color: 'var(--accent)' }}>
                      {formatPrice(listing.price, listing.currency)}
                    </span>
                  </button>
                )
              })}
            </div>
          )}

          {/* All results link */}
          <button
            type="button"
            onMouseDown={submit}
            className="w-full text-left px-4 py-3 text-sm font-semibold flex items-center gap-2 border-t"
            style={{
              borderColor: 'var(--border)',
              color: 'var(--accent)',
              background: 'transparent',
              border: 'none',
              borderTop: '1px solid var(--border)',
              cursor: 'pointer',
            }}
          >
            <Search size={14} />
            Виж всички резултати за „{query}“
          </button>
        </div>
      )}
    </div>
  )
}

// Bold-ва съвпадащите букви
function highlight(text: string, query: string) {
  const idx = text.toLowerCase().indexOf(query.toLowerCase())
  if (idx === -1) return <span>{text}</span>
  return (
    <span>
      {text.slice(0, idx)}
      <span style={{ color: 'var(--accent)', fontWeight: 700 }}>{text.slice(idx, idx + query.length)}</span>
      {text.slice(idx + query.length)}
    </span>
  )
}
