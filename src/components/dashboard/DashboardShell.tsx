import { getNotificationFeed } from '@/lib/notifications'
import { BROWSER_PRIVACY_COOKIE } from '@/lib/browser-privacy'
import { cookies } from 'next/headers'
import type { ReactNode } from 'react'
import { createClient } from '@/lib/supabase/server'
import { getCurrentUserAndRole } from '@/lib/admin-auth'
import { adsEnabled } from '@/lib/ads'
import { manufacturingEnabled } from '@/lib/manufacturing/spec'
import { DashboardFrame } from './DashboardFrame'
import type { DashboardArea, DashboardContext } from './navigation'

/**
 * Shared frame for the buyer, maker and admin areas: sidebar, breadcrumbs and mobile menu.
 * It only decides what to show. Every page keeps its own login and permission checks, and
 * the data here is read with the visitor's own session, so RLS applies as before.
 */
export async function DashboardShell({ children }: { children: ReactNode }) {
  const supabase = await createClient()
  // The role column is not readable with the visitor's session; admin-auth reads it server-side.
  const { user, role } = await getCurrentUserAndRole()
  // Signed-out visitors get the page as is; the page itself redirects to /login.
  if (!user) return children

  const [{ data: profile }, { data: shop }, unread, store] = await Promise.all([
    supabase.from('profiles').select('full_name').eq('id', user.id).maybeSingle(),
    supabase.from('my_shop').select('name, slug, plan:plans(name)').eq('owner_id', user.id).maybeSingle(),
    getNotificationFeed(supabase, user.id),
    cookies(),
  ])

  const plan = shop?.plan as { name?: string } | { name?: string }[] | null | undefined
  const context: DashboardContext = {
    name: profile?.full_name?.trim() || user.email?.split('@')[0] || 'Профил',
    email: user.email ?? '',
    role,
    shop: shop ? { name: shop.name, slug: shop.slug, plan: (Array.isArray(plan) ? plan[0]?.name : plan?.name) ?? null } : null,
    unread: unread.count,
    ads: adsEnabled(),
    manufacturing: manufacturingEnabled(),
  }
  const saved = /^1[01]$/.test(store.get(BROWSER_PRIVACY_COOKIE)?.value ?? '') ? store.get('dash_area')?.value : undefined
  const initialArea: DashboardArea = saved === 'maker' || saved === 'admin' ? saved : 'buyer'

  return <DashboardFrame context={context} initialArea={initialArea}>{children}</DashboardFrame>
}
