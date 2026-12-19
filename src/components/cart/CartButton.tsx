'use client'

import { useSyncExternalStore } from 'react'
import Link from 'next/link'
import { ShoppingCart } from 'lucide-react'
import { getCartCount, CART_EVENT } from '@/lib/cart'

function subscribe(onChange: () => void) {
  window.addEventListener(CART_EVENT, onChange)
  window.addEventListener('storage', onChange)
  return () => {
    window.removeEventListener(CART_EVENT, onChange)
    window.removeEventListener('storage', onChange)
  }
}

export function CartButton() {
  const count = useSyncExternalStore(subscribe, getCartCount, () => 0)

  return (
    <Link prefetch={false}
      href="/cart"
      className="relative inline-flex size-10 shrink-0 items-center justify-center rounded-lg text-ink transition-colors hover:bg-subtle"
      aria-label={count > 0 ? `Количка, ${count} ${count === 1 ? 'артикул' : 'артикула'}` : 'Количка'}
    >
      <ShoppingCart size={19} strokeWidth={1.75} aria-hidden="true" />
      {count > 0 && (
        <span
          aria-hidden="true"
          className="absolute top-1 right-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-gold px-1 text-[10px] font-semibold text-white"
        >
          {count > 99 ? '99+' : count}
        </span>
      )}
    </Link>
  )
}
