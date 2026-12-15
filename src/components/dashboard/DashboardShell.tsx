import { cookies } from 'next/headers'
import type { ReactNode } from 'react'
import { createClient } from '@/lib/supabase/server'
import { getCurrentUserAndRole } from '@/lib/admin-auth'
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

  const [{ data: profile }, { data: shop }, unread, store, balance, history] = await Promise.all([
    supabase.from('profiles').select('full_name').eq('id', user.id).maybeSingle(),
    supabase.from('shops').select('name, slug, plan:plans(name)').eq('owner_id', user.id).maybeSingle(),
    supabase.from('order_notifications').select('order_id', { count: 'exact', head: true })
      .eq('recipient_id', user.id).is('read_at', null),
    cookies(),
    supabase.from('credit_balances').select('balance').eq('user_id', user.id).maybeSingle(),
    supabase.from('credit_transactions').select('id', { count: 'exact', head: true }).eq('user_id', user.id),
  ])

  const plan = shop?.plan as { name?: string } | { name?: string }[] | null | undefined
  const context: DashboardContext = {
    name: profile?.full_name?.trim() || user.email?.split('@')[0] || 'Профил',
    email: user.email ?? '',
    role,
    shop: shop ? { name: shop.name, slug: shop.slug, plan: (Array.isArray(plan) ? plan[0]?.name : plan?.name) ?? null } : null,
    unread: unread.count ?? 0,
    legacyCredits: Number(balance.data?.balance ?? 0) > 0 || (history.count ?? 0) > 0,
  }
  const saved = store.get('dash_area')?.value
  const initialArea: DashboardArea = saved === 'maker' || saved === 'admin' ? saved : 'buyer'

  return <DashboardFrame context={context} initialArea={initialArea}>{children}</DashboardFrame>
}
