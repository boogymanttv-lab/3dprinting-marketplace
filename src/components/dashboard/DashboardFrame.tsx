'use client'

import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'
import { Suspense, useEffect, useState, type ReactNode } from 'react'
import { ArrowUpRight, ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import { ROLE_LABELS } from '@/types'
import {
  AREA_HOME, AREA_LABELS, areaForPath, areasFor, breadcrumbsFor, isActive, navFor,
  type DashboardArea, type DashboardContext, type NavItem,
} from './navigation'

import { BROWSER_PRIVACY_EVENT, browserCookieAllowed } from '@/lib/browser-privacy'

const AREA_COOKIE = 'dash_area'

function NavLink({ item, active, compact }: { item: NavItem; active: boolean; compact?: boolean }) {
  return (
    <Link
      href={item.href}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'group relative flex items-center gap-3 rounded-md text-[14px] font-medium transition-colors',
        compact ? 'min-h-9 border px-2 whitespace-nowrap' : 'min-h-10 px-3 py-2',
        active
          ? compact ? 'border-gold bg-gold text-white' : 'bg-gold-soft text-gold before:absolute before:inset-y-2 before:left-0 before:w-0.5 before:rounded-full before:bg-gold'
          : compact ? 'border-line-strong bg-white text-ink' : 'text-muted hover:bg-subtle hover:text-ink',
      )}
    >
      {!compact && <item.icon size={17} strokeWidth={1.75} aria-hidden="true" className={active ? 'text-gold' : undefined} />}
      <span className={cn(!compact && 'min-w-0 flex-1')}>{item.label}</span>
      {item.badge ? (
        <span className={cn('inline-flex min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] font-semibold',
          active && compact ? 'bg-white text-ink' : 'bg-gold text-white')}>
          {item.badge}<span className="sr-only"> непрочетени</span>
        </span>
      ) : null}
      {item.external && !compact && <ArrowUpRight size={14} aria-hidden="true" className="text-muted" />}
    </Link>
  )
}

function Frame({ context, initialArea, children }: { context: DashboardContext; initialArea: DashboardArea; children: ReactNode }) {
  const pathname = usePathname()
  const search = useSearchParams().toString()
  const areas = areasFor(context)
  const pathArea = areaForPath(pathname)
  // Shared pages (messages, settings) keep the menu the visitor came from.
  const [lastArea, setLastArea] = useState<DashboardArea>(areas.includes(initialArea) ? initialArea : 'buyer')
  const area = pathArea && areas.includes(pathArea) ? pathArea : lastArea
  if (pathArea && areas.includes(pathArea) && pathArea !== lastArea) setLastArea(pathArea)

  useEffect(() => {
    function saveArea() {
      if (browserCookieAllowed('functional')) document.cookie = `${AREA_COOKIE}=${area}; path=/; max-age=2592000; samesite=lax`
    }
    saveArea()
    window.addEventListener(BROWSER_PRIVACY_EVENT, saveArea)
    return () => window.removeEventListener(BROWSER_PRIVACY_EVENT, saveArea)
  }, [area])

  const groups = navFor(area, context)
  const crumbs = breadcrumbsFor(pathname, search, area, groups)

  const switcher = areas.length > 1 && (
    <div role="tablist" aria-label="Раздел" className="grid grid-flow-col auto-cols-fr rounded-lg border border-line bg-subtle p-1">
      {areas.map(option => (
        <Link key={option} href={AREA_HOME[option]} role="tab" aria-label={AREA_LABELS[option]} aria-selected={option === area}
          className={cn('flex h-8 flex-1 items-center justify-center rounded-md px-1.5 text-[12px] font-medium whitespace-nowrap transition-colors',
            option === area ? 'bg-white text-ink shadow-xs' : 'text-muted hover:text-ink')}>
          {option === 'admin' ? 'Админ' : AREA_LABELS[option]}
        </Link>
      ))}
    </div>
  )

  return (
    <div className="mx-auto w-full max-w-[1440px] lg:grid lg:grid-cols-[272px_minmax(0,1fr)]">
      <aside className="workspace-sidebar hidden border-r border-line bg-white lg:block" aria-label="Меню на профила">
        <div className="sticky top-[var(--header-h)] flex max-h-[calc(100dvh-var(--header-h))] flex-col gap-5 overflow-y-auto px-4 py-6">
          <div className="workspace-identity">
            <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-gold">{AREA_LABELS[area]}</p>
            <p className="truncate text-[15px] font-semibold text-ink">{area === 'maker' && context.shop ? context.shop.name : context.name}</p>
            <p className="mt-0.5 truncate text-[13px] text-muted">
              {area === 'admin' ? ROLE_LABELS[context.role]
                : area === 'maker' && context.shop ? `План ${context.shop.plan ?? 'Free'}` : context.email}
            </p>
          </div>
          {switcher}
          <nav aria-label={AREA_LABELS[area]} className="flex flex-col gap-5">
            {groups.map((group, index) => (
              <div key={group.label ?? index}>
                {group.label && <p className="mb-1.5 px-3 text-[11px] font-semibold tracking-wide text-muted uppercase">{group.label}</p>}
                <ul className="flex flex-col gap-0.5">
                  {group.items.map(item => <li key={item.href}><NavLink item={item} active={isActive(item, pathname, search)} /></li>)}
                </ul>
              </div>
            ))}
          </nav>
          {area === 'buyer' && !context.shop && (
            <Link href="/plans" className="rounded-xl border border-line bg-subtle p-4 text-sm transition-colors hover:border-line-strong">
              <span className="block font-semibold text-ink">Имаш 3D принтер?</span>
              <span className="mt-1 block text-muted">Отвори магазин и приемай поръчки.</span>
            </Link>
          )}
        </div>
      </aside>

      <div className="workspace-content min-w-0">
        {/* Keep the current workspace visible without horizontal scrolling. */}
        <div className="border-b border-line bg-white lg:hidden">
          <div className="space-y-3 px-4 py-3 sm:px-6">
            {switcher}
            <details key={pathname + search} className="group rounded-lg border border-line">
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-3 text-sm font-medium text-ink">
                <span>Меню · {AREA_LABELS[area]}</span>
                <ChevronRight size={16} aria-hidden="true" className="text-muted transition-transform group-open:rotate-90" />
              </summary>
              <nav aria-label={AREA_LABELS[area]} className="space-y-4 border-t border-line p-3">
                {groups.map((group, index) => (
                  <div key={group.label ?? index}>
                    {group.label && <p className="mb-1 px-3 text-xs font-semibold uppercase tracking-wide text-muted">{group.label}</p>}
                    <ul>{group.items.map(item => <li key={item.href}><NavLink item={item} active={isActive(item, pathname, search)} /></li>)}</ul>
                  </div>
                ))}
              </nav>
            </details>
          </div>
        </div>

        <div className="workspace-inner px-4 py-5 sm:px-6 lg:px-8 lg:py-7">
          <nav aria-label="Навигация" className="workspace-crumbs mb-5 text-[13px] text-muted">
            <ol className="flex flex-wrap items-center gap-1">
              {crumbs.map((crumb, index) => (
                <li key={crumb.label + index} className="flex items-center gap-1">
                  {index > 0 && <ChevronRight size={13} aria-hidden="true" />}
                  {crumb.href ? <Link href={crumb.href} className="hover:text-ink">{crumb.label}</Link>
                    : <span aria-current="page" className="text-ink">{crumb.label}</span>}
                </li>
              ))}
            </ol>
          </nav>
          {children}
        </div>
      </div>
    </div>
  )
}

export function DashboardFrame(props: { context: DashboardContext; initialArea: DashboardArea; children: ReactNode }) {
  // useSearchParams needs a Suspense boundary; the fallback still shows the page itself.
  return (
    <Suspense fallback={<div className="workspace-inner px-4 py-5 sm:px-6 lg:px-8 lg:py-7">{props.children}</div>}>
      <Frame {...props} />
    </Suspense>
  )
}
