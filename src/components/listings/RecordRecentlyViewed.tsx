'use client'

import { useEffect } from 'react'
import { addRecentlyViewed } from '@/lib/recently-viewed'
import { observeGrowthView } from '@/lib/growth-view'

interface Props { id: string; title: string; price: number; currency: string; image: string | null; shopName: string | null }

export function RecordRecentlyViewed({ id, title, price, currency, image, shopName }: Props) {
  useEffect(() => {
    addRecentlyViewed({ id, title, price, currency, image, shopName })
    return observeGrowthView('listing', id)
  }, [id, title, price, currency, image, shopName])
  return null
}
