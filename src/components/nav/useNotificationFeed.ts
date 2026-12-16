'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { getNotificationFeed, type NotificationFeed } from '@/lib/notifications'

const POLL_MS = 90_000
const MIN_GAP_MS = 8_000

/**
 * Header counters without a socket: one fetch on mount, on tab focus, after a route change (throttled)
 * and every 90 s while the tab is visible. Nothing runs for hidden tabs or signed-out visitors.
 */
export function useNotificationFeed(supabase: SupabaseClient, userId: string | null, pathname: string) {
  const [feed, setFeed] = useState<NotificationFeed | null>(null)
  const lastRun = useRef(0)
  const inflight = useRef(false)

  const refresh = useCallback(async (force = false) => {
    if (!userId || inflight.current) return
    if (!force && Date.now() - lastRun.current < MIN_GAP_MS) return
    inflight.current = true
    lastRun.current = Date.now()
    try {
      const next = await getNotificationFeed(supabase, userId)
      setFeed(next)
    } catch {
      /* keep the previous counters on a transient error */
    } finally {
      inflight.current = false
    }
  }, [supabase, userId])

  useEffect(() => {
    if (!userId) return
    const kick = setTimeout(() => { void refresh(true) }, 0)
    const onVisible = () => { if (document.visibilityState === 'visible') void refresh() }
    const timer = setInterval(() => { if (document.visibilityState === 'visible') void refresh(true) }, POLL_MS)
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', onVisible)
    return () => {
      clearTimeout(kick); clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', onVisible)
    }
  }, [refresh, userId])

  useEffect(() => {
    if (!userId) return
    const t = setTimeout(() => { void refresh() }, 0)
    return () => clearTimeout(t)
  }, [pathname, refresh, userId])

  return { feed: userId ? feed : null, refresh }
}
