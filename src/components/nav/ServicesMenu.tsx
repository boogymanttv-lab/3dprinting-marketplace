'use client'

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { ChevronDown } from 'lucide-react'

const links = [
  ['/custom', 'Индивидуална изработка'],
  ['/requests/new', 'Заяви изработка'],
  ['/requests', 'Отворени заявки'],
]

export function ServicesMenu() {
  const [open, setOpen] = useState(false)
  const [pinned, setPinned] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const delay = useRef<ReturnType<typeof setTimeout>>(undefined)

  function close() {
    clearTimeout(delay.current)
    setOpen(false)
    setPinned(false)
  }

  useEffect(() => {
    function outside(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) close()
    }
    document.addEventListener('pointerdown', outside)
    return () => {
      clearTimeout(delay.current)
      document.removeEventListener('pointerdown', outside)
    }
  }, [])

  return (
    <div ref={root} className="relative"
      onPointerEnter={event => {
        if (event.pointerType !== 'mouse') return
        clearTimeout(delay.current)
        setOpen(true)
      }}
      onPointerLeave={event => {
        if (event.pointerType === 'mouse') delay.current = setTimeout(close, 160)
      }}
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) close() }}
      onKeyDown={event => {
        if (event.key === 'Escape') {
          close()
          trigger.current?.focus()
        }
      }}>
      <button ref={trigger} type="button" aria-expanded={open} aria-controls="services-menu"
        className="flex min-h-11 items-center gap-1 rounded-lg px-2 text-sm font-medium hover:bg-subtle"
        onClick={() => {
          if (open && pinned) close()
          else { setOpen(true); setPinned(true) }
        }}>
        Услуги <ChevronDown size={15} aria-hidden="true" />
      </button>
      {open && <div id="services-menu" className="absolute left-0 z-50 min-w-56 pt-1">
        <div className="rounded-xl border border-line bg-white p-1.5 shadow-overlay">
          {links.map(([href, label]) => <Link prefetch={false} key={href} href={href} onClick={close} className="dropdown-item">{label}</Link>)}
        </div>
      </div>}
    </div>
  )
}
