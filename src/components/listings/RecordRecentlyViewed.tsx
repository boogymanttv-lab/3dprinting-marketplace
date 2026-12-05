'use client'

import { useEffect } from 'react'
import { addRecentlyViewed } from '@/lib/recently-viewed'

interface Props {
  id: string
  title: string
  price: number
  currency: string
  image: string | null
  shopName: string | null
}

export function RecordRecentlyViewed({ id, title, price, currency, image, shopName }: Props) {
  useEffect(() => {
    addRecentlyViewed({ id, title, price, currency, image, shopName })
    // Брояч на прегледи — веднъж на сесия за обява (страницата е кеширана и не може да го прави сама)
    try {
      const key = `viewed:${id}`
      if (!sessionStorage.getItem(key)) {
        sessionStorage.setItem(key, '1')
        fetch(`/api/listings/${id}/view`, { method: 'POST', keepalive: true }).catch(() => {})
      }
    } catch { /* sessionStorage недостъпен */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  return null
}
