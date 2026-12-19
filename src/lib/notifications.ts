import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { renderPlanNotification, type PlanNotificationKind } from '@/lib/plans/notifications'
import type { SupabaseClient } from '@supabase/supabase-js'
import { orderNumber } from '@/lib/order-display'
import { manufacturingItems } from '@/lib/manufacturing/feed'

export type NotificationKind = 'message' | 'payment' | 'order' | 'moderation' | 'offer' | 'plan' | 'announcement'

export interface NotificationItem {
  id: string
  kind: NotificationKind
  title: string
  detail?: string
  href: string
  at: string | null
  read?: boolean
}

export interface NotificationFeed {
  items: NotificationItem[]
  count: number
  manageable: boolean
  /** Sum of unread messages across conversations (for the message icon). */
  unreadMessages: number
}

const STATUS_TEXT: Record<string, string> = {
  accepted: 'е приета от производителя',
  processing: 'се изработва',
  shipped: 'е изпратена',
  completed: 'е завършена',
  cancelled: 'е отказана',
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/**
 * One feed from records the platform already keeps: unread conversations, unread payment notices, orders waiting
 * for the maker, listings returned by a moderator and new offers on the buyer's open requests. Every item is
 * derived from a real row the signed-in user can read under RLS; nothing is stored or invented here.
 */
export async function getNotificationFeed(db: SupabaseClient, userId: string): Promise<NotificationFeed> {
  // my_shop is scoped by auth.uid(); direct shops.owner_id is not readable by browser roles.
  const { data: shop, error } = await db.from('my_shop').select('id').maybeSingle()
  if (error) throw new Error('Notification shop unavailable.')

  const [asBuyer, asSeller, payments, newOrders, flagged, myRequests, plans, announcements, statusNotes] = await Promise.all([
    db.from('conversations').select('id, last_message, last_message_at, buyer_unread, shop:shops(name)').eq('buyer_id', userId).gt('buyer_unread', 0),
    shop ? db.from('conversations').select('id, last_message, last_message_at, seller_unread').eq('shop_id', shop.id).gt('seller_unread', 0) : Promise.resolve({ data: [] }),
    db.from('order_notifications').select('order_id, audience, created_at, read_at').eq('recipient_id', userId).order('created_at', { ascending: false }).limit(20),
    shop ? db.from('orders').select('id, listing_title, created_at').eq('shop_id', shop.id).eq('status', 'new').order('created_at', { ascending: false }).limit(20) : Promise.resolve({ data: [] }),
    shop ? db.from('listings').select('id, title, moderation_note, flagged_at').eq('shop_id', shop.id).eq('moderation_status', 'flagged').limit(20) : Promise.resolve({ data: [] }),
    db.from('requests').select('id, title, created_at, offers:request_offers!request_offers_request_id_fkey(id, status, created_at)').eq('buyer_id', userId).eq('status', 'open').limit(30),
    createAdminClient().from('plan_notifications').select('id, kind, payload, created_at, read_at').eq('user_id', userId).order('created_at', { ascending: false }).limit(50),
    db.from('platform_announcements').select('id,title,body,published_at').not('published_at','is',null).order('published_at',{ ascending: false }).limit(50),
    db.from('order_status_notifications').select('id, order_id, status, created_at, read_at').eq('recipient_id', userId).order('created_at', { ascending: false }).limit(20),
  ])

  const items: NotificationItem[] = []
  let unreadMessages = 0

  for (const c of (asBuyer.data ?? []) as unknown as { id: string; last_message: string | null; last_message_at: string | null; buyer_unread: number; shop: { name: string } | { name: string }[] | null }[]) {
    unreadMessages += c.buyer_unread
    const shopName = Array.isArray(c.shop) ? c.shop[0]?.name : c.shop?.name
    items.push({ id: `msg-b-${c.id}-${c.last_message_at ?? ''}`, kind: 'message', title: `${plural(c.buyer_unread, 'ново съобщение', 'нови съобщения')}${shopName ? ` от ${shopName}` : ''}`, detail: c.last_message ?? undefined, href: `/messages?conversation=${c.id}`, at: c.last_message_at })
  }
  for (const c of (asSeller.data ?? []) as { id: string; last_message: string | null; last_message_at: string | null; seller_unread: number }[]) {
    unreadMessages += c.seller_unread
    items.push({ id: `msg-s-${c.id}-${c.last_message_at ?? ''}`, kind: 'message', title: plural(c.seller_unread, 'ново съобщение от купувач', 'нови съобщения от купувач'), detail: c.last_message ?? undefined, href: `/messages?conversation=${c.id}`, at: c.last_message_at })
  }
  for (const p of (payments.data ?? []) as { order_id: string; audience: 'buyer' | 'seller'; created_at: string; read_at: string | null }[]) {
    items.push({
      id: `pay-${p.order_id}-${p.audience}`, kind: 'payment',
      title: `${p.audience === 'seller' ? 'Платена поръчка' : 'Потвърдено плащане'} ${orderNumber(p.order_id)}`,
      href: (p.audience === 'seller' ? '/dashboard/orders' : '/dashboard/my-orders') + `?order=${p.order_id}`,
      at: p.created_at, read: !!p.read_at,
    })
  }
  for (const o of (newOrders.data ?? []) as { id: string; listing_title: string; created_at: string }[]) {
    items.push({ id: `ord-${o.id}`, kind: 'order', title: `Нова поръчка ${orderNumber(o.id)} чака отговор`, detail: o.listing_title, href: `/dashboard/orders?order=${o.id}`, at: o.created_at })
  }
  for (const l of (flagged.data ?? []) as { id: string; title: string; moderation_note: string | null; flagged_at: string | null }[]) {
    items.push({ id: `mod-${l.id}-${l.flagged_at ?? ''}`, kind: 'moderation', title: `Обявата „${l.title}“ е за редакция`, detail: l.moderation_note ?? undefined, href: `/dashboard/listings/${l.id}/edit`, at: l.flagged_at })
  }
  for (const r of (myRequests.data ?? []) as unknown as { id: string; title: string; offers: { id: string; status: string; created_at: string }[] | null }[]) {
    const pending = (r.offers ?? []).filter(o => o.status === 'pending')
    for (const offer of pending) items.push({ id: `off-${offer.id}`, kind: 'offer', title: `Нова оферта по заявка „${r.title}“`, href: `/requests/${r.id}`, at: offer.created_at })
  }

  for (const n of (statusNotes.data ?? []) as { id: string; order_id: string; status: string; created_at: string; read_at: string | null }[]) {
    items.push({ id: `ost-${n.id}`, kind: 'order', title: `Поръчка ${orderNumber(n.order_id)} ${STATUS_TEXT[n.status] ?? 'е променена'}`, href: `/dashboard/my-orders?order=${n.order_id}`, at: n.created_at, read: !!n.read_at })
  }

  if (process.env.NEXT_PUBLIC_PRINTINGBG_MANUFACTURING === 'on') items.push(...await manufacturingItems(db, userId, shop?.id ?? null))

  for (const p of plans.data ?? []) {
    const content = renderPlanNotification(p.kind as PlanNotificationKind, p.payload ?? {})
    if (content) items.push({ id: `plan-${p.id}`, kind: 'plan', title: content.title, detail: content.body, href: content.href, at: p.created_at, read: !!p.read_at })
  }
  for (const a of announcements.data ?? []) items.push({ id: `announcement-${a.id}`, kind: 'announcement', title: a.title, detail: a.body, href: '/account/notifications', at: a.published_at })
  const unique = [...new Map(items.map(item => [item.id, item])).values()]
  const receipts = await readNotificationReceipts(db, userId, unique.map(item => item.id))
  const visible = unique.filter(item => !receipts.states.get(item.id)?.hidden)
    .map(item => ({ ...item, read: Boolean(item.read || receipts.states.has(item.id)) }))
    .sort((a, b) => (Date.parse(b.at ?? '') || 0) - (Date.parse(a.at ?? '') || 0))
  return { items: visible, count: visible.filter(item => !item.read).length, unreadMessages, manageable: receipts.available }
}

export async function readNotificationReceipts(db: SupabaseClient, userId: string, ids: string[]) {
  // Query only the IDs currently in the feed, in batches small enough for PostgREST URLs.
  const chunks = Array.from({ length: Math.max(1, Math.ceil(ids.length / 30)) }, (_, i) => ids.slice(i * 30, (i + 1) * 30))
  const rows = await Promise.all(chunks.map(chunk => {
    const query = db.from('notification_receipts').select('item_key, hidden').eq('user_id', userId)
    return chunk.length ? query.in('item_key', chunk) : query.limit(0)
  }))
  const available = rows.every(row => !row.error)
  if (!available && rows.some(row => row.error && !['42P01', 'PGRST205'].includes(row.error.code))) throw new Error('Notification receipts unavailable')
  return { available, states: new Map(rows.flatMap(row => (row.data ?? []).map(item => [item.item_key, item] as const))) }
}
