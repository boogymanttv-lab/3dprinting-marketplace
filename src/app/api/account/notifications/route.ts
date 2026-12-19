import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { getNotificationFeed } from '@/lib/notifications'

const reply = (value: object, status = 200) =>
  NextResponse.json(value, { status, headers: { 'Cache-Control': 'private, no-store' } })

export async function GET() {
  const db = await createClient()
  const { data: { user } } = await db.auth.getUser()
  if (!user) return reply({}, 401)
  try {
    return reply(await getNotificationFeed(db, user.id))
  } catch {
    return reply({}, 503)
  }
}

export async function POST(request: Request) {
  if (!request.headers.get('content-type')?.startsWith('application/json')) return reply({}, 415)
  const db = await createClient()
  const { data: { user } } = await db.auth.getUser()
  if (!user) return reply({}, 401)
  const input = await request.json().catch(() => null)
  if (!input || !['read', 'hide', 'all'].includes(input.action) ||
    (input.action !== 'all' && (typeof input.id !== 'string' || input.id.length > 160))) return reply({}, 400)
  try {
    const feed = await getNotificationFeed(db, user.id)
    if (!feed.manageable) return reply({}, 503)
    const items = input.action === 'all' ? feed.items.filter(item => !item.read) : feed.items.filter(item => item.id === input.id)
    if (items.length) {
      const { error } = await createAdminClient().from('notification_receipts')
        .upsert(items.map(item => ({ user_id: user.id, item_key: item.id, hidden: input.action === 'hide' })),
          { onConflict: 'user_id,item_key', ignoreDuplicates: input.action !== 'hide' })
      if (error) return reply({}, 503)
    }
    const ids = new Set(items.map(item => item.id))
    const visible = feed.items.filter(item => input.action !== 'hide' || !ids.has(item.id))
      .map(item => ids.has(item.id) ? { ...item, read: true } : item)
    return reply({ ...feed, items: visible, count: visible.filter(item => !item.read).length })
  } catch {
    return reply({}, 503)
  }
}
