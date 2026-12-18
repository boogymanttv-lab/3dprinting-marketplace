'use client'
import { useEffect } from 'react'
import { observeGrowthView } from '@/lib/growth-view'
export function ShopView({ id }: { id: string }) {
  useEffect(() => observeGrowthView('shop', id), [id])
  return null
}
