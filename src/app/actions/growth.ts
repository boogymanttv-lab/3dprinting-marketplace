'use server'

import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getCurrentUserAndRole, hasMinRole } from '@/lib/admin-auth'

const uuid = /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i
type Result = { ok: boolean }

async function session() {
  const client = await createClient()
  const { data: { user } } = await client.auth.getUser()
  return user ? { client, id: user.id } : null
}

export async function getShopFollow(id: string) {
  const s = await session()
  if (!s || !uuid.test(id)) return { signedIn: false, following: false }
  const { data } = await s.client.from('shop_follows').select('shop_id').eq('user_id', s.id).eq('shop_id', id).maybeSingle()
  return { signedIn: true, following: Boolean(data) }
}

export async function setShopFollow(shopId: string, follow: boolean): Promise<Result> {
  const s = await session()
  if (!s || !uuid.test(shopId)) return { ok: false }
  const { error } = follow
    ? await s.client.from('shop_follows').insert({ user_id: s.id, shop_id: shopId, notifications_enabled: false })
    : await s.client.from('shop_follows').delete().eq('user_id', s.id).eq('shop_id', shopId)
  if (error) return { ok: false }
  revalidatePath('/account/growth')
  return { ok: true }
}

export async function saveSearch(query: string, category = ''): Promise<Result> {
  const s = await session()
  const q = typeof query === 'string' ? query.trim().replace(/\s+/g, ' ') : ''
  if (!s || q.length < 2 || q.length > 100 || !/^[a-z0-9-]{0,80}$/.test(category)) return { ok: false }
  const { error } = await s.client.from('saved_searches').insert({ user_id: s.id, query: q, category, notifications_enabled: false })
  if (error) return { ok: false }
  revalidatePath('/account/growth')
  return { ok: true }
}

export async function updateGrowthPreference(kind: 'shop' | 'search', id: string, enabled: boolean | null): Promise<Result> {
  const s = await session()
  if (!s || !uuid.test(id) || !['shop','search'].includes(kind)) return { ok: false }
  const table = kind === 'shop' ? 'shop_follows' : 'saved_searches'
  const column = kind === 'shop' ? 'shop_id' : 'id'
  const base = enabled === null ? s.client.from(table).delete() : s.client.from(table).update({ notifications_enabled: enabled === true })
  const { error } = await base.eq('user_id', s.id).eq(column, id)
  if (error) return { ok: false }
  revalidatePath('/account/growth')
  return { ok: true }
}

export async function setReferralEnabled(id: string, enabled: boolean): Promise<Result> {
  const { user, role } = await getCurrentUserAndRole()
  if (!user || !hasMinRole(role, 'operator') || !uuid.test(id)) return { ok: false }
  const { error } = await createAdminClient().from('growth_referral_codes').update({ enabled: enabled === true }).eq('user_id', id)
  if (error) return { ok: false }
  revalidatePath('/admin/growth')
  return { ok: true }
}
