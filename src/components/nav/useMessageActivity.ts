'use client'

import { useEffect } from 'react'
import { createClient } from '@/lib/supabase/client'
import { MESSAGE_ACTIVITY } from '@/lib/message-events'

// Realtime is the fast path. A small, visible-tab-only check also works when
// the Realtime publication or the websocket is unavailable.
export function useMessageActivity(userId: string | null, onChange: () => void) {
  useEffect(() => {
    if (!userId) return
    const db = createClient()
    let stopped = false
    let shopId: string | null = null
    let signature: string | null = null
    let checking = false
    let timer: ReturnType<typeof setTimeout>
    let debounce: ReturnType<typeof setTimeout> | undefined
    let channel: ReturnType<typeof db.channel> | undefined

    const notify = () => {
      if (stopped) return
      clearTimeout(debounce)
      debounce = setTimeout(() => {
        if (stopped) return
        window.dispatchEvent(new Event(MESSAGE_ACTIVITY))
        onChange()
      }, 500)
    }

    async function check() {
      if (stopped || checking || document.visibilityState !== 'visible') return
      checking = true
      try {
        let query = db.from('conversations')
          .select('id,buyer_id,buyer_unread,seller_unread,last_message_at')
          .order('id')
        query = shopId ? query.or(`buyer_id.eq.${userId},shop_id.eq.${shopId}`) : query.eq('buyer_id', userId!)
        const { data, error } = await query
        if (stopped || error || !data) return
        const next = JSON.stringify(data)
        if (signature !== null && signature !== next) notify()
        signature = next
      } catch {
        // Keep the last snapshot and retry on the next visible-tab check.
      } finally { checking = false }
    }
    const poll = async () => {
      await check()
      if (!stopped) timer = setTimeout(poll, 30000)
    }
    const visible = () => { if (document.visibilityState === 'visible') void check() }

    void (async () => {
      const { data: shop } = await Promise.resolve(db.from('my_shop').select('id').maybeSingle()).catch(() => ({ data: null }))
      if (stopped) return
      shopId = shop?.id ?? null
      channel = db.channel(`conversation-activity:${userId}`)
      for (const filter of [`buyer_id=eq.${userId}`, ...(shopId ? [`shop_id=eq.${shopId}`] : [])]) {
        channel = channel.on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'conversations', filter }, notify)
          .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'conversations', filter }, notify)
      }
      channel.subscribe()
      await poll()
    })()
    document.addEventListener('visibilitychange', visible)
    window.addEventListener('focus', visible)
    return () => {
      stopped = true
      clearTimeout(timer)
      clearTimeout(debounce)
      document.removeEventListener('visibilitychange', visible)
      window.removeEventListener('focus', visible)
      if (channel) void db.removeChannel(channel)
    }
  }, [userId, onChange])
}
