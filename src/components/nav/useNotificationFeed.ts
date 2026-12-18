'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { getNotificationFeed, type NotificationFeed } from '@/lib/notifications'

const POLL_MS = 180_000
const MIN_GAP_MS = 15_000

// Refresh only visible, signed-in sessions. Failed polls back off without losing the last feed.
export function useNotificationFeed(supabase: SupabaseClient, userId: string | null, pathname: string) {
  const [feed, setFeed] = useState<NotificationFeed | null>(null)
  const lastRun = useRef(0)
  const inflight = useRef(false)
  const failures = useRef(0)
  const generation = useRef(0)
  const invalidate = useCallback(() => { generation.current++ }, [])
  const refresh = useCallback(async () => {
    if (!userId || inflight.current || Date.now()-lastRun.current < MIN_GAP_MS) return
    const version = generation.current
    inflight.current = true
    lastRun.current = Date.now()
    try {
      const next = await getNotificationFeed(supabase, userId)
      if (version === generation.current) { setFeed(next); failures.current = 0 }
    } catch {
      failures.current = Math.min(failures.current + 1, 3)
    } finally { inflight.current = false }
  }, [supabase, userId])
  useEffect(() => {
    if (!userId) return
    let stopped = false
    let timer: ReturnType<typeof setTimeout>
    const poll = async () => {
      if (document.visibilityState === 'visible') await refresh()
      if (!stopped) timer = setTimeout(poll, POLL_MS * 2**failures.current)
    }
    const visible = () => { if (document.visibilityState === 'visible') void refresh() }
    timer = setTimeout(poll, 0)
    document.addEventListener('visibilitychange', visible)
    window.addEventListener('focus', visible)
    return () => {
      stopped = true; invalidate(); lastRun.current = 0; failures.current = 0
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', visible); window.removeEventListener('focus', visible)
    }
  }, [refresh, userId, invalidate])
  useEffect(() => {
    if (!userId) return
    const timer = setTimeout(() => { void refresh() }, 0)
    return () => clearTimeout(timer)
  }, [pathname, refresh, userId])
  return { feed: userId ? feed : null, refresh }
}
