import type { SupabaseClient } from '@supabase/supabase-js'
import type { NotificationItem } from '@/lib/notifications'

const DAY = 86400000
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** 006: manufacturing notices DERIVED from real rows the signed-in user can read under RLS (nothing stored, nothing e-mailed, so nothing can be sent twice):
 *  new matched requests and expiring offers for the maker, deadline reminders for the buyer, fresh clarifications for both, production deadlines. Items disappear by themselves when the state changes. */
export async function manufacturingItems(db: SupabaseClient, userId: string, shopId: string | null): Promise<NotificationItem[]> {
  const now = Date.now(); const items: NotificationItem[] = []
  const soon = new Date(now + 3 * DAY).toISOString().slice(0, 10)
  const [matches, myOffers, deadlines, comments, production] = await Promise.all([
    shopId ? db.from('request_matches').select('request_id, score, created_at, request:requests!inner(id, title, status)').eq('shop_id', shopId).eq('requests.status', 'open').gt('created_at', new Date(now - 14 * DAY).toISOString()).order('created_at', { ascending: false }).limit(30) : Promise.resolve({ data: [] }),
    shopId ? db.from('request_offers').select('id, request_id, status, valid_until, request:requests(title)').eq('shop_id', shopId).limit(60) : Promise.resolve({ data: [] }),
    db.from('requests').select('id, title, deadline').eq('buyer_id', userId).eq('status', 'open').not('deadline', 'is', null).lte('deadline', soon).limit(20),
    db.from('request_offer_comments').select('id, author_id, created_at, offer:request_offers(request_id, request:requests(title))').neq('author_id', userId).gt('created_at', new Date(now - 2 * DAY).toISOString()).order('created_at', { ascending: false }).limit(20),
    shopId ? db.from('custom_orders').select('order_id, due_at, stage').eq('shop_id', shopId).not('stage', 'in', '(shipped,completed)').not('due_at', 'is', null).lte('due_at', soon).limit(20) : Promise.resolve({ data: [] }),
  ])
  type Rel<T> = T | T[] | null
  const one = <T,>(v: Rel<T>) => (Array.isArray(v) ? v[0] : v) ?? null
  const offered = new Set(((myOffers.data ?? []) as { request_id: string }[]).map(o => o.request_id))
  for (const m of (matches.data ?? []) as unknown as { request_id: string; created_at: string; request: Rel<{ title: string }> }[]) {
    if (offered.has(m.request_id)) continue
    items.push({ id: `mfg-match-${m.request_id}`, kind: 'offer', title: `Нова заявка за теб: „${one(m.request)?.title ?? 'Заявка'}“`, detail: 'Подходяща по технология, материал и размери.', href: `/requests/${m.request_id}`, at: m.created_at })
  }
  for (const o of (myOffers.data ?? []) as unknown as { id: string; request_id: string; status: string; valid_until: string | null; request: Rel<{ title: string }> }[]) {
    if (o.status !== 'pending' || !o.valid_until) continue
    const left = new Date(o.valid_until).getTime() - now
    if (left > 0 && left < 2 * DAY) items.push({ id: `mfg-exp-${o.id}-${o.valid_until}`, kind: 'offer', title: `Офертата ти по „${one(o.request)?.title ?? 'заявка'}“ изтича скоро`, href: `/requests/${o.request_id}`, at: o.valid_until })
  }
  for (const r of (deadlines.data ?? []) as { id: string; title: string; deadline: string }[]) {
    const days = Math.round((new Date(`${r.deadline}T00:00:00Z`).getTime() - Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate())) / DAY)
    items.push({ id: `mfg-dl-${r.id}-${r.deadline}`, kind: 'offer', title: days < 0 ? `Срокът на заявка „${r.title}“ е минал` : `Желаният срок по „${r.title}“ изтича след ${plural(days, 'ден', 'дни')}`, href: `/requests/${r.id}`, at: r.deadline })
  }
  const seen = new Set<string>()
  for (const c of (comments.data ?? []) as unknown as { id: string; created_at: string; offer: Rel<{ request_id: string; request: Rel<{ title: string }> }> }[]) {
    const off = one(c.offer); if (!off || seen.has(off.request_id)) continue; seen.add(off.request_id)
    items.push({ id: `mfg-cmt-${c.id}`, kind: 'message', title: `Ново уточнение по „${one(off.request)?.title ?? 'заявка'}“`, href: `/requests/${off.request_id}`, at: c.created_at })
  }
  for (const p of (production.data ?? []) as { order_id: string; due_at: string }[]) {
    items.push({ id: `mfg-due-${p.order_id}-${p.due_at}`, kind: 'order', title: 'Наближава срокът за производство', href: `/dashboard/production?order=${p.order_id}`, at: p.due_at })
  }
  return items
}
