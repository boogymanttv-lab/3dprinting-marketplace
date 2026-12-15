'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { ShoppingCart } from 'lucide-react'
import { getCartCount, CART_EVENT } from '@/lib/cart'

export function CartButton() {
  const [count, setCount] = useState(0)

  useEffect(() => {
    setCount(getCartCount())
    const update = () => setCount(getCartCount())
    window.addEventListener(CART_EVENT, update)
    window.addEventListener('storage', update)
    return () => {
      window.removeEventListener(CART_EVENT, update)
      window.removeEventListener('storage', update)
    }
  }, [])

  return (
    <Link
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
