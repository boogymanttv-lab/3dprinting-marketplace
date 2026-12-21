'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { NotificationFeed } from '@/lib/notifications'
import { NOTIFICATION_REFRESH } from './NotificationActions'
import { useMessageActivity } from './useMessageActivity'

const POLL_MS = 180_000
const MIN_GAP_MS = 15_000

// Refresh only visible, signed-in sessions. Failed polls back off without losing the last feed.
export function useNotificationFeed(userId: string | null, pathname: string) {
  const [feed, setFeed] = useState<{ owner: string; data: NotificationFeed } | null>(null)
  const lastRun = useRef(0)
  const inflight = useRef(false)
  const failures = useRef(0)
  const generation = useRef(0)
  const invalidate = useCallback(() => { generation.current++ }, [])
  const queued = useRef(false)
  const refreshRef = useRef<(force?: boolean) => Promise<void>>(async () => {})
  const refresh = useCallback(async (force = false) => {
    if (!userId) return
    if (inflight.current) { queued.current ||= force; return }
    if (!force && Date.now()-lastRun.current < MIN_GAP_MS) return
    const version = generation.current
    inflight.current = true
    lastRun.current = Date.now()
    try {
      const response = await fetch('/api/account/notifications', { cache: 'no-store' })
      if (!response.ok) throw new Error('Feed unavailable')
      const next = await response.json() as NotificationFeed
      if (version === generation.current && !queued.current) { setFeed({ owner: userId, data: next }); failures.current = 0 }
    } catch {
      failures.current = Math.min(failures.current + 1, 3)
    } finally {
      inflight.current = false
      if (queued.current) { queued.current = false; void refreshRef.current(true) }
    }
  }, [userId])
  useEffect(() => { refreshRef.current = refresh }, [refresh])
  const refreshMessages = useCallback(() => { void refreshRef.current(true) }, [])
  useMessageActivity(userId, refreshMessages)
  const replace = useCallback((data: NotificationFeed) => {
    if (!userId) return
    invalidate()
    setFeed({ owner: userId, data })
  }, [userId, invalidate])
  useEffect(() => {
    if (!userId) return
    let stopped = false
    let timer: ReturnType<typeof setTimeout>
    const poll = async () => {
      if (document.visibilityState === 'visible') await refresh()
      if (!stopped) timer = setTimeout(poll, POLL_MS * 2**failures.current)
    }
    const visible = () => { if (document.visibilityState === 'visible') void refresh() }
    const changed = () => { void refresh(true) }
    timer = setTimeout(() => { void refresh(true).then(() => { if (!stopped) timer = setTimeout(poll, POLL_MS) }) }, 0)
    window.addEventListener(NOTIFICATION_REFRESH, changed)
    document.addEventListener('visibilitychange', visible)
    window.addEventListener('focus', visible)
    return () => {
      stopped = true; invalidate(); lastRun.current = 0; failures.current = 0
      clearTimeout(timer)
      window.removeEventListener(NOTIFICATION_REFRESH, changed)
      document.removeEventListener('visibilitychange', visible); window.removeEventListener('focus', visible)
    }
  }, [refresh, userId, invalidate])
  useEffect(() => {
    if (!userId) return
    const timer = setTimeout(() => { void refresh() }, 0)
    return () => clearTimeout(timer)
  }, [pathname, refresh, userId])
  return { feed: feed?.owner === userId ? feed.data : null, replace }
}
