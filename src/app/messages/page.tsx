'use client'
import { NOTIFICATION_REFRESH } from '@/components/nav/NotificationActions'
import { SUPPORT_EMAIL } from '@/lib/support'

import { useEffect, useLayoutEffect, useState, useRef } from 'react'
import { useSearchParams, useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { formatRelativeTime, formatDate } from '@/lib/utils'
import Link from 'next/link'
import { Send, ArrowLeft, Flag, Search } from 'lucide-react'
import type { User } from '@supabase/supabase-js'
import { Suspense } from 'react'
import { hasAnalyticsConsent, trackAnalytics } from '@/lib/analytics'
import { MESSAGE_ACTIVITY } from '@/lib/message-events'
import { isMessageRead, type MessageReceipt } from '@/lib/message-receipts'

interface Message {
  id: string
  conversation_id: string
  content: string
  sender_id: string
  created_at: string
  sender?: { full_name: string | null }
}

function mergeMessages(current: Message[], incoming: Message[]) {
  const byId = new Map(current.map(message => [message.id, message]))
  incoming.forEach(message => byId.set(message.id, message))
  return [...byId.values()].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))
}

interface Conversation {
  id: string
  listing_id: string | null
  shop_id: string
  buyer_id: string
  last_message: string | null
  last_message_at: string | null
  buyer_unread: number
  seller_unread: number
  shop?: { name: string; slug: string }
  listing?: { title: string }
  buyer?: { full_name: string | null; created_at?: string; id?: string }
}

function MessagesContent() {
  const searchParams = useSearchParams()
  const router = useRouter()
  const requestedConversation = searchParams.get('conversation')
  const [supabase] = useState(createClient)

  const [user, setUser] = useState<User | null>(null)
  const [shopId, setShopId] = useState<string | null>(null)
  const [conversations, setConversations] = useState<Conversation[]>([])
  const [selectedConversation, setActiveConv] = useState<Conversation | null | undefined>(undefined)
  const [lastRequested, setLastRequested] = useState(requestedConversation)
  if (lastRequested !== requestedConversation) {
    setLastRequested(requestedConversation)
    setActiveConv(undefined)
  }
  const activeConv = selectedConversation === undefined
    ? conversations.find(item => item.id === requestedConversation) ?? null
    : selectedConversation
  const [messages, setMessages] = useState<Message[]>([])
  const [newMsg, setNewMsg] = useState('')
  const [sending, setSending] = useState(false)
  const [query, setQuery] = useState('')
  const [onlyUnread, setOnlyUnread] = useState(false)
  const [readError, setReadError] = useState(false)
  const [sendError, setSendError] = useState(false)
  const [receipt, setReceipt] = useState<MessageReceipt | null>(null)
  const messagePanelRef = useRef<HTMLDivElement>(null)
  const openedConversation = useRef<string | null>(null)
  const stickToBottom = useRef(true)

  useLayoutEffect(() => {
    const id = activeConv?.id ?? null
    if (openedConversation.current !== id) {
      openedConversation.current = id
      stickToBottom.current = true
    }
    const panel = messagePanelRef.current
    if (id && panel && stickToBottom.current) panel.scrollTop = panel.scrollHeight
  }, [activeConv?.id, messages])

  async function loadConversations(uid: string, sid?: string, autoOpen = true) {
    let q = supabase
      .from('conversations')
      .select('*, shop:shops(name, slug), listing:listings(title), buyer:profiles(id, full_name, created_at)')
      .order('last_message_at', { ascending: false })

    if (sid) {
      q = q.or(`buyer_id.eq.${uid},shop_id.eq.${sid}`)
    } else {
      q = q.eq('buyer_id', uid)
    }

    const { data } = await q
    setConversations(data ?? [])

    if (!autoOpen || requestedConversation) return

    // Auto-open from URL params
    const paramShopId = searchParams.get('shop')
    const paramListingId = searchParams.get('listing')
    if (paramShopId && paramListingId && data) {
      const existing = data.find(c => c.shop_id === paramShopId && c.listing_id === paramListingId)
      if (existing) {
        setActiveConv(existing)
      } else if (uid) {
        // Create new conversation
        const { data: newConv } = await supabase
          .from('conversations')
          .insert({ shop_id: paramShopId, listing_id: paramListingId, buyer_id: uid })
          .select('*, shop:shops(name, slug), listing:listings(title), buyer:profiles(id, full_name, created_at)')
          .single()
        if (newConv) {
          setConversations(prev => [newConv, ...prev])
          setActiveConv(newConv)
        }
      }
    }
  }


  useEffect(() => {
    supabase.auth.getUser().then(async ({ data }) => {
      if (!data.user) { router.push('/login?redirectTo=/messages'); return }
      setUser(data.user)

      // Get shop if seller
      const { data: shop } = await supabase
        .from('my_shop')
        .select('id')
        .eq('owner_id', data.user.id)
        .maybeSingle()
      if (shop) setShopId(shop.id)

      loadConversations(data.user.id, shop?.id)
    })
  // eslint-disable-next-line react-hooks/exhaustive-deps -- run once on mount
  }, [])

  useEffect(() => {
    if (!user?.id) return
    const changed = () => { void loadConversations(user.id, shopId ?? undefined, false) }
    window.addEventListener(MESSAGE_ACTIVITY, changed)
    return () => window.removeEventListener(MESSAGE_ACTIVITY, changed)
  // eslint-disable-next-line react-hooks/exhaustive-deps -- reload for the current participant
  }, [user?.id, shopId])

  async function markRead(conversation: Conversation, retry = false) {
    const field = conversation.buyer_id === user?.id ? 'buyer_unread' : conversation.shop_id === shopId ? 'seller_unread' : null
    if (!field || conversation[field] === 0) return
    const { data, error } = await supabase.from('conversations').update({ [field]: 0 })
      .eq('id', conversation.id).eq(field, conversation[field]).select('id').maybeSingle()
    if (error || (!data && !retry)) { setReadError(true); return }
    if (!data) return
    setReadError(false)
    setConversations(current => current.map(item => item.id === conversation.id ? { ...item, [field]: 0 } : item))
    window.dispatchEvent(new Event(NOTIFICATION_REFRESH))
  }

  useEffect(() => {
    if (!activeConv || !user) return
    const id = activeConv.id
    const uid = user.id
    let cancelled = false
    let running = false
    let queued = false
    let lastSnapshot = ''
    async function readVisible() {
      if (running) { queued = true; return }
      running = true
      try {
        const { data: snapshot } = await supabase.from('conversations').select('buyer_unread,seller_unread,last_message_at').eq('id', id).maybeSingle()
        const snapshotKey = snapshot ? JSON.stringify(snapshot) : ''
        if (snapshotKey && snapshotKey === lastSnapshot) return
        const { data, error } = await supabase.from('messages').select('*, sender:profiles(full_name)')
          .eq('conversation_id', id).order('created_at')
        if (cancelled || error || !data) return
        lastSnapshot = snapshotKey
        if (snapshot && activeConv) {
          setReceipt({ conversationId: id, unread: activeConv.buyer_id === uid ? snapshot.seller_unread : snapshot.buyer_unread,
            through: snapshot.last_message_at })
        }
        // A refresh started before a successful send must not remove that message.
        setMessages(current => mergeMessages(current.filter(m => m.conversation_id === id), data))
        if (snapshot && activeConv && document.visibilityState === 'visible') await markRead({ ...activeConv, ...snapshot }, true)
      } finally {
        running = false
        if (!cancelled && queued) { queued = false; void readVisible() }
      }
    }
    void readVisible()
    const channel = supabase.channel(`messages:${id}`).on('postgres_changes', {
      event: 'INSERT', schema: 'public', table: 'messages', filter: `conversation_id=eq.${id}`,
    }, payload => {
      if (document.visibilityState === 'visible') void readVisible()
      else {
        const item = payload.new as Message
        const field = activeConv.buyer_id === user.id ? 'buyer_unread' : 'seller_unread'
        if (item.sender_id !== user.id) setConversations(current => current.map(c => c.id === id ? { ...c, [field]: c[field] + 1 } : c))
        window.dispatchEvent(new Event(NOTIFICATION_REFRESH))
      }
    }).on('postgres_changes', {
      event: 'UPDATE', schema: 'public', table: 'conversations', filter: `id=eq.${id}`,
    }, () => { if (document.visibilityState === 'visible') void readVisible() }).subscribe()
    const onVisible = () => { if (document.visibilityState === 'visible') void readVisible() }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener(MESSAGE_ACTIVITY, onVisible)
    const timer = setInterval(onVisible, 30000)
    return () => {
      cancelled = true
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener(MESSAGE_ACTIVITY, onVisible)
      clearInterval(timer)
      void supabase.removeChannel(channel)
    }
  // The participant is resolved when the conversation opens. The server verifies ownership on each update.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeConv?.id, user?.id, shopId])

  async function sendMessage(e: React.FormEvent) {
    e.preventDefault()
    if (sending || !newMsg.trim() || !activeConv || !user) return
    setSending(true)
    setSendError(false)

    const { data: sent, error } = await supabase.from('messages').insert({
      conversation_id: activeConv.id,
      sender_id: user.id,
      content: newMsg.trim(),
    }).select('id,conversation_id,content,sender_id,created_at').single()

    if (error || !sent) {
      setSendError(true)
      setSending(false)
      return
    }

    // Display the confirmed insert immediately, even if Realtime is delayed.
    stickToBottom.current = true
    setMessages(current => mergeMessages(current, [sent as Message]))
    setReceipt(null)
    setNewMsg('')
    const sentAt = sent.created_at
    setActiveConv(current => current?.id === activeConv.id ? { ...current, last_message: sent.content, last_message_at: sentAt } : current)
    setConversations(current => current.map(conv => conv.id === activeConv.id ? { ...conv, last_message: sent.content, last_message_at: sentAt } : conv))
    const updateConversation = () => supabase.from('conversations').update({
      last_message: newMsg.trim(),
      last_message_at: sentAt,
    }).eq('id', activeConv.id)
    const firstBuyerMessage = activeConv.buyer_id === user.id && shopId !== activeConv.shop_id && !activeConv.last_message_at
    try {
      if (firstBuyerMessage && hasAnalyticsConsent()) {
        // Only the sender that moves the conversation from empty to active records the contact.
        const { data: firstContact, error: contactError } = await updateConversation().is('last_message_at', null).select('id').maybeSingle()
        if (firstContact) trackAnalytics('contact_seller', { method: 'message' })
        else if (contactError) await updateConversation()
        else await updateConversation().lt('last_message_at', sentAt)
      } else {
        await updateConversation()
      }
    } catch {
      // The message is already saved; do not prompt a duplicate send.
    } finally {
      setSending(false)
      window.dispatchEvent(new Event(MESSAGE_ACTIVITY))
    }
  }

  const isSeller = (conv: Conversation) => conv.buyer_id !== user?.id && shopId === conv.shop_id
  const unreadOf = (conv: Conversation) => isSeller(conv) ? conv.seller_unread : conv.buyer_unread
  const nameOf = (conv: Conversation) => (isSeller(conv) ? conv.buyer?.full_name : conv.shop?.name) ?? 'Неизвестен'
  const totalUnread = conversations.reduce((n, c) => n + unreadOf(c), 0)
  const visible = conversations.filter(c => {
    if (onlyUnread && unreadOf(c) === 0) return false
    const needle = query.trim().toLowerCase()
    return !needle || `${nameOf(c)} ${c.listing?.title ?? ''} ${c.last_message ?? ''}`.toLowerCase().includes(needle)
  })
  const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map(w => w[0]?.toUpperCase() ?? '').join('') || '?'
  const visibleMessages = messages.filter(message => message.conversation_id === activeConv?.id)
  const outgoingFromEnd = new Map<string, number>()
  let outgoingCount = 0
  for (let i = visibleMessages.length - 1; i >= 0; i--) {
    if (visibleMessages[i].sender_id === user?.id) outgoingFromEnd.set(visibleMessages[i].id, ++outgoingCount)
  }

  return (
    <div className="mx-auto flex h-[min(70dvh,720px)] min-h-[380px] max-w-6xl flex-col">
      <div className="mb-4 flex items-end justify-between gap-4">
        <div>
          {readError && <p role="alert" className="text-sm text-danger">Прочитането не е запазено. Опитай отново.</p>}
          <h1 className="text-[28px] font-semibold tracking-[-0.02em] text-ink">Съобщения</h1>
          <p className="mt-1 text-sm text-muted">{conversations.length === 0 ? 'Все още няма разговори.' : `${conversations.length} разговора${totalUnread ? ` · ${totalUnread} непрочетени` : ''}`}</p>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 overflow-hidden rounded-xl border border-line bg-white">
        <section aria-label="Разговори" className={`${activeConv ? 'hidden md:flex' : 'flex'} w-full shrink-0 flex-col border-r border-line md:w-80`}>
          <div className="space-y-3 border-b border-line p-3">
            <div className="relative">
              <Search size={15} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
              <input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Търси в разговорите" aria-label="Търси в разговорите"
                className="h-10 w-full rounded-lg border border-line-strong bg-white pl-9 pr-3 text-sm text-ink placeholder:text-muted/80 focus:border-ink focus:outline-none focus:ring-4 focus:ring-gold/15" />
            </div>
            <div className="flex gap-1.5">
              {[{ v: false, label: 'Всички' }, { v: true, label: `Непрочетени${totalUnread ? ` (${totalUnread})` : ''}` }].map(t => (
                <button key={String(t.v)} type="button" aria-pressed={onlyUnread === t.v} onClick={() => setOnlyUnread(t.v)}
                  className={`h-8 rounded-md px-3 text-[13px] font-medium ${onlyUnread === t.v ? 'bg-ink text-white' : 'text-muted hover:bg-subtle hover:text-ink'}`}>{t.label}</button>
              ))}
            </div>
          </div>

          <ul className="flex-1 overflow-y-auto">
            {visible.length === 0 && (
              <li className="p-8 text-center text-sm text-muted">
                {conversations.length === 0 ? 'Започни разговор от страницата на обява или магазин.' : 'Няма разговори по този филтър.'}
              </li>
            )}
            {visible.map(conv => {
              const isActive = activeConv?.id === conv.id
              const unread = unreadOf(conv)
              return (
                <li key={conv.id}>
                  <button type="button" onClick={() => setActiveConv(conv)} aria-current={isActive ? 'true' : undefined}
                    className={`flex w-full items-start gap-3 border-b border-line px-4 py-3.5 text-left transition-colors ${isActive ? 'bg-gold-soft' : 'hover:bg-subtle/60'}`}>
                    <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-subtle text-xs font-semibold text-muted ring-1 ring-line">{initials(nameOf(conv))}</span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between gap-2">
                        <span className={`truncate text-sm ${unread ? 'font-semibold' : 'font-medium'} text-ink`}>{nameOf(conv)}</span>
                        {conv.last_message_at && <time className="shrink-0 text-[11px] text-muted">{formatRelativeTime(conv.last_message_at)}</time>}
                      </span>
                      {conv.listing?.title && <span className="block truncate text-xs text-muted">{conv.listing.title}</span>}
                      <span className="mt-0.5 flex items-center justify-between gap-2">
                        <span className="truncate text-[13px] text-muted">{conv.last_message ?? 'Няма съобщения'}</span>
                        {unread > 0 && <span aria-label={`${unread} непрочетени`} className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-ink text-[11px] font-semibold text-white">{unread}</span>}
                      </span>
                    </span>
                  </button>
                  {unread > 0 && <button type="button" className="min-h-11 px-4 text-left text-xs font-medium text-gold hover:underline"
                    onClick={() => void markRead(conv)}>Маркирай като прочетено</button>}
                </li>
              )
            })}
          </ul>
        </section>

        {activeConv ? (
          <section aria-label="Разговор" className="flex min-w-0 flex-1 flex-col">
            <header className="flex items-center gap-3 border-b border-line px-4 py-3">
              <button type="button" aria-label="Назад към разговорите" className="rounded-md p-1.5 text-ink hover:bg-subtle md:hidden" onClick={() => setActiveConv(null)}><ArrowLeft size={18} aria-hidden="true" /></button>
              <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-subtle text-xs font-semibold text-muted ring-1 ring-line">{initials(nameOf(activeConv))}</span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-ink">
                  {isSeller(activeConv) ? nameOf(activeConv) : <Link href={`/stores/${activeConv.shop?.slug}`} className="hover:underline">{nameOf(activeConv)}</Link>}
                </p>
                <p className="truncate text-xs text-muted">
                  {activeConv.listing_id && activeConv.listing?.title
                    ? <>Относно <Link href={`/listings/${activeConv.listing_id}`} className="underline underline-offset-2 hover:text-ink">{activeConv.listing.title}</Link></>
                    : isSeller(activeConv) && activeConv.buyer?.created_at ? `Член от ${formatDate(activeConv.buyer.created_at)}` : null}
                </p>
              </div>
              <a
                href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(
                  isSeller(activeConv)
                    ? `Сигнал за купувач: ${activeConv.buyer?.full_name ?? activeConv.buyer_id}`
                    : `Сигнал за магазин: ${activeConv.shop?.name ?? ''}`
                )}&body=${encodeURIComponent(`Разговор ID: ${activeConv.id}\n\nОпиши проблема тук:\n`)}`}
                className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[13px] text-muted hover:bg-subtle hover:text-ink"
              >
                <Flag size={14} aria-hidden="true" /> <span className="hidden sm:inline">Докладвай</span>
              </a>
            </header>

            <div ref={messagePanelRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain bg-subtle/50 p-4"
              onScroll={e => {
                const panel = e.currentTarget
                stickToBottom.current = panel.scrollHeight - panel.scrollTop - panel.clientHeight < 80
              }}>
              {visibleMessages.length === 0 && <p className="py-10 text-center text-sm text-muted">Напиши първото съобщение.</p>}
              {visibleMessages.map(msg => {
                const isMe = msg.sender_id === user?.id
                const read = isMe && isMessageRead(activeConv.id, msg.created_at, outgoingFromEnd.get(msg.id) ?? 0, receipt)
                return (
                  <div key={msg.id} className={`flex ${isMe ? 'justify-end' : 'justify-start'}`}>
                    <div className={`flex max-w-[80%] flex-col gap-1 sm:max-w-[70%] ${isMe ? 'items-end' : 'items-start'}`}>
                      <p className={`whitespace-pre-wrap rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${isMe ? 'rounded-br-md bg-gold text-white' : 'rounded-bl-md border border-line bg-white text-ink'}`}>{msg.content}</p>
                      <span className="px-1 text-[11px] text-muted"><time>{formatRelativeTime(msg.created_at)}</time>{isMe && <> · {read ? 'Прочетено' : 'Изпратено'}</>}</span>
                    </div>
                  </div>
                )
              })}
            </div>

            {sendError && <p role="alert" className="px-3 pt-2 text-sm text-danger">Съобщението не беше изпратено. Опитай отново.</p>}
            <form onSubmit={sendMessage} className="flex items-end gap-2 border-t border-line p-3">
              <textarea value={newMsg} onChange={e => setNewMsg(e.target.value)} rows={1} aria-label="Съобщение" placeholder="Напиши съобщение…"
                onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.currentTarget.form?.requestSubmit() } }}
                className="max-h-32 min-h-11 flex-1 resize-none rounded-lg border border-line-strong bg-white px-3.5 py-2.5 text-[15px] text-ink placeholder:text-muted/80 focus:border-ink focus:outline-none focus:ring-4 focus:ring-gold/15" />
              <button type="submit" disabled={sending || !newMsg.trim()} aria-label="Изпрати"
                className="inline-flex size-11 shrink-0 items-center justify-center rounded-lg bg-gold text-white transition-opacity disabled:opacity-40">
                <Send size={17} aria-hidden="true" />
              </button>
            </form>
          </section>
        ) : (
          <div className="hidden flex-1 items-center justify-center md:flex">
            <div className="text-center">
              <p className="font-medium text-ink">Избери разговор</p>
              <p className="mt-1 text-sm text-muted">или изпрати съобщение от страница на обява</p>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

export default function MessagesPage() {
  return <Suspense><MessagesContent /></Suspense>
}
