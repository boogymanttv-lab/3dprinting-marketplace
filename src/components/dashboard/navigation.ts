import {
  BarChart3, Bell, ClipboardList, FileText, Gift, Megaphone, Heart, Inbox, Layers, LayoutDashboard, Mail, MessageCircle,
  Package, Settings, ShieldAlert, ShoppingBag, Star, Store, Users, Wallet, type LucideIcon, ShieldCheck, Factory, Wrench, CreditCard } from 'lucide-react'
import { Network } from 'lucide-react'
import type { UserRole } from '@/types'

export type DashboardArea = 'buyer' | 'maker' | 'admin'

export interface NavItem {
  href: string
  label: string
  icon: LucideIcon
  /** Extra paths that highlight this item (detail pages). */
  match?: string[]
  /** Leaves the dashboard (public page). */
  external?: boolean
  badge?: number
}

export interface NavGroup { label?: string; items: NavItem[]; collapsible?: boolean }

export interface DashboardContext {
  name: string
  email: string
  role: UserRole
  shop: { name: string; slug: string; plan: string | null } | null
  unread: number
  /** 005J: the seller advertising area is shown only while PRINTINGBG_ADS is on. */
  ads?: boolean
  /** 006: manufacturing area (capabilities, production) shown only while PRINTINGBG_MANUFACTURING is on. */
  manufacturing?: boolean
}

const RANK: Record<UserRole, number> = { user: 0, moderator: 1, operator: 2, super_admin: 3 }
const atLeast = (role: UserRole, min: UserRole) => RANK[role] >= RANK[min]

export const AREA_LABELS: Record<DashboardArea, string> = { buyer: 'Профил', maker: 'Магазин', admin: 'Администрация' }
export const AREA_HOME: Record<DashboardArea, string> = { buyer: '/account', maker: '/dashboard', admin: '/admin' }

// Every item points to a page that exists and works today. Target-menu entries with no
// implementation yet are listed in docs/mission-005b-platform-architecture-report.md instead.
export function navFor(area: DashboardArea, context: DashboardContext): NavGroup[] {
  if (area === 'buyer') return [
    { items: [{ href: '/account', label: 'Общ преглед', icon: LayoutDashboard }] },
    { label: 'Поръчки и изработка', items: [
      { href: '/dashboard/my-orders', label: 'Моите поръчки', icon: Package, match: ['/dashboard/my-orders/'] },
      { href: '/account/requests', label: 'Заявки и получени оферти', icon: ClipboardList },
      { href: '/studio#projects', label: 'Моите 3D проекти', icon: Factory, external: true },
    ] },
    { label: 'Запазени', items: [
      { href: '/favorites', label: 'Любими', icon: Heart },
      { href: '/account/growth', label: 'Следвани и запазени търсения', icon: Star },
      { href: '/account/referrals', label: 'Реферална програма', icon: Network },
      { href: '/account/reviews', label: 'Моите отзиви', icon: Star },
    ] },
    { label: 'Акаунт', items: [
      { href: '/messages', label: 'Съобщения', icon: MessageCircle },
      { href: '/account/notifications', label: 'Известия', icon: Bell, badge: context.unread || undefined },
      { href: '/account/privacy', label: 'Поверителност', icon: ShieldCheck },
      { href: '/dashboard/settings', label: 'Лични настройки', icon: Settings },
    ] },
  ]

  if (area === 'maker') return [
    { items: [{ href: '/dashboard', label: 'Общ преглед', icon: LayoutDashboard }] },
    { label: 'Моят магазин', collapsible: true, items: [
      { href: '/dashboard/listings', label: 'Обяви', icon: Package, match: ['/dashboard/listings/'] },
      ...(context.shop ? [{ href: `/stores/${context.shop.slug}`, label: 'Публичен магазин', icon: Store, external: true }] : []),
      { href: '/dashboard/reviews', label: 'Отзиви', icon: Star },
    ] },
    { label: 'Поръчки', collapsible: true, items: [
      { href: '/dashboard/orders', label: 'Всички поръчки', icon: ShoppingBag },
      { href: '/dashboard/complaints', label: 'Рекламации', icon: ShieldCheck },
    ] },
    { label: 'Производство', collapsible: true, items: [
      { href: '/dashboard/requests', label: 'Заявки и оферти', icon: ClipboardList },
      ...(context.manufacturing ? [{ href: '/dashboard/production', label: 'Производствен процес', icon: Factory }, { href: '/dashboard/capabilities', label: 'Производствени възможности', icon: Wrench }] : []),
    ] },
    { label: 'Финанси', collapsible: true, items: [
      { href: '/dashboard/payments#card-payments', label: 'Картови плащания', icon: CreditCard },
      { href: '/dashboard/payments', label: 'Финансова история', icon: Wallet },
      { href: '/dashboard/invoices', label: 'Документи и комисиони', icon: FileText },
    ] },
    { label: 'Развитие', collapsible: true, items: [
      { href: '/dashboard/stats', label: 'Статистика', icon: BarChart3 },
      { href: '/dashboard/referrals', label: 'Реферална програма', icon: Network },
      ...(context.ads ? [{ href: '/dashboard/ads', label: 'Рекламни кампании', icon: Megaphone }] : []),
      { href: '/dashboard/subscription', label: 'Абонаментен план', icon: Layers },
    ] },
    { items: [
      { href: '/dashboard/settings', label: 'Настройки', icon: Settings },
    ] },
  ]

  const role = context.role
  const operator = atLeast(role, 'operator')
  const groups: NavGroup[] = [
    { items: [{ href: '/admin', label: 'Общ преглед', icon: LayoutDashboard }] },
    ...(operator ? [{ label: 'Хора и магазини', items: [
      { href: '/admin/users', label: 'Потребители', icon: Users },
      { href: '/admin/sellers', label: 'Производители', icon: ShieldCheck },
      { href: '/admin/seller-verification', label: 'Потвърждение на производители', icon: ShieldCheck },
      { href: '/admin/shops', label: 'Магазини', icon: Store },
    ] }] : []),
    { label: 'Маркетплейс', items: [
      { href: '/admin/listings', label: 'Обяви', icon: Package, match: ['/admin/listings/'] },
      { href: '/admin/listings?status=flagged', label: 'Модерация', icon: ShieldAlert },
    ] },
    ...(operator ? [
      { label: 'Производство и поръчки', items: [
        { href: '/admin/requests', label: 'Заявки', icon: Inbox },
        ...(context.manufacturing ? [{ href: '/admin/manufacturing', label: 'Производствена мрежа', icon: Factory }] : []),
        { href: '/admin/orders', label: 'Поръчки', icon: ShoppingBag },
        { href: '/admin/order-complaints', label: 'Рекламации', icon: ShieldAlert },
      ] },
      { label: 'Финанси', items: [{ href: '/admin/billing', label: 'Финансов център', icon: Wallet }] },
      { label: 'Операции', items: [
        { href: '/admin/growth', label: 'Развитие', icon: BarChart3 },
        { href: '/admin/referrals', label: 'Реферална програма', icon: Network },
        { href: '/admin/operations', label: 'Оперативно управление', icon: ClipboardList },
        { href: '/admin/safety', label: 'Сигнали за безопасност', icon: ShieldCheck },
        { href: '/admin/incidents', label: 'Инциденти', icon: ShieldAlert },
      ] },
      { label: 'Право и поверителност', items: [
        { href: '/admin/legal', label: 'Правни текстове', icon: FileText },
        { href: '/admin/compliance', label: 'Условия и жалби', icon: FileText },
        { href: '/admin/privacy', label: 'Поверителност', icon: ShieldCheck },
      ] },
    ] : []),
    ...(role === 'super_admin' ? [
      { label: 'Планове и реклама', items: [
        { href: '/admin/plans', label: 'Планове', icon: Layers },
        { href: '/admin/privileges', label: 'Привилегии и преференции', icon: Gift },
        { href: '/admin/promo', label: 'Промо линкове', icon: Gift },
        { href: '/admin/ads', label: 'Реклама', icon: Megaphone },
      ] },
      { label: 'Съдържание и комуникация', items: [
        { href: '/admin/blog', label: 'Блог и SEO', icon: FileText },
        { href: '/admin/email', label: 'Имейли', icon: Mail },
        { href: '/admin/studio', label: '3D Studio', icon: Factory },
      ] },
    ] : []),
  ]
  return groups
}

/** Areas this account can open. Visual only: every page still checks permissions itself. */
export function areasFor(context: DashboardContext): DashboardArea[] {
  return [
    'buyer',
    ...(context.shop ? ['maker' as const] : []),
    ...(atLeast(context.role, 'moderator') ? ['admin' as const] : []),
  ]
}

const SHARED = ['/messages', '/dashboard/settings']

/** The area a path belongs to, or null for pages shared by buyers and makers. */
export function areaForPath(pathname: string): DashboardArea | null {
  if (SHARED.some(path => pathname === path || pathname.startsWith(path + '/'))) return null
  if (pathname.startsWith('/admin')) return 'admin'
  if (pathname.startsWith('/dashboard/my-orders')) return 'buyer'
  if (pathname.startsWith('/dashboard')) return 'maker'
  return 'buyer'
}

// Labels for pages below a menu item, for the breadcrumb trail.
const DEEP_LABELS: [RegExp, string][] = [
  [/^\/dashboard\/listings\/new$/, 'Нова обява'],
  [/^\/dashboard\/listings\/[^/]+\/edit$/, 'Редакция на обява'],
  [/^\/dashboard\/my-orders\/payment$/, 'Плащане'],
  [/^\/dashboard\/my-orders\/[^/]+\/review$/, 'Отзив'],
  [/^\/admin\/listings\/[^/]+\/edit$/, 'Редакция на обява'],
]

export function breadcrumbsFor(pathname: string, search: string, area: DashboardArea, groups: NavGroup[]) {
  const items = groups.flatMap(group => group.items)
  const current = pathname + (search ? `?${search}` : '')
  const exact = items.find(item => item.href === current) ?? items.find(item => item.href === pathname)
  const parent = exact ?? items.find(item => item.match?.some(prefix => pathname.startsWith(prefix)))
  const trail: { label: string; href?: string }[] = [{ label: AREA_LABELS[area], href: AREA_HOME[area] }]
  if (parent && parent.href !== AREA_HOME[area]) trail.push({ label: parent.label, href: parent.href })
  const deep = DEEP_LABELS.find(([pattern]) => pattern.test(pathname))
  if (deep) trail.push({ label: deep[1] })
  // The last crumb is the current page and is not a link.
  const last = trail[trail.length - 1]
  if (last.href === current || last.href === pathname) delete last.href
  return trail
}

export function isActive(item: NavItem, pathname: string, search: string): boolean {
  const [path, query] = item.href.split('#')[0].split('?')
  if (query) return pathname === path && search === query
  if (pathname === path) return !(path === '/admin/listings' && search.includes('status=flagged'))
  return Boolean(item.match?.some(prefix => pathname.startsWith(prefix)))
}
