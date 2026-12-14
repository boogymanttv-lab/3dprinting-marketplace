'use client'

import { useEffect, useTransition } from 'react'
import { useRouter } from 'next/navigation'

export function OrderRefresh({ result = false }: { result?: boolean }) {
  const router = useRouter()
  const [refreshing, startTransition] = useTransition()
  useEffect(() => {
    let count = 0
    const refresh = () => {
      if (document.visibilityState !== 'visible') return
      if (document.activeElement?.closest('form')) return
      if (result && count++ >= 12) return
      router.refresh()
    }
    const timer = setInterval(refresh, result ? 2500 : 15000)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [router, result])

  return result ? <button type="button" className="btn-primary" disabled={refreshing}
    onClick={() => startTransition(() => router.refresh())}>
    {refreshing ? 'Проверяваме…' : 'Провери отново'}
  </button> : null
}
