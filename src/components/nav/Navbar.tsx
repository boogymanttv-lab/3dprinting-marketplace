'use client'

import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { CartButton } from '@/components/cart/CartButton'
import { Logo } from '@/components/LogoMark'
import { SearchBar } from '@/components/search/SearchBar'
import { Dialog } from '@/components/ui/Dialog'
import { ServicesMenu } from './ServicesMenu'
import { Tooltip } from '@/components/ui/Tooltip'
import { ButtonLink } from '@/components/ui/Button'
import { cn } from '@/lib/utils'
import studioStyles from '@/components/studio/studio-workspace.module.css'
import { newListingHref } from '@/lib/safe-redirect'
import { useNotificationFeed } from './useNotificationFeed'
import { NotificationBell, CountBadge } from './NotificationBell'
import type { User } from '@supabase/supabase-js'
import {
  Home, Store, MessageCircle, User as UserIcon, Search, Menu, LayoutGrid, PencilRuler,
  Plus, LogOut, LayoutDashboard, Settings, ChevronDown, Package, Heart, Shield, ClipboardList, ArrowRight, Bell,
} from 'lucide-react'

const PRIMARY_LINKS = [
  { href: '/', label: 'Начало', match: (p: string) => p === '/' },
  { href: '/listings', label: 'Обяви', match: (p: string) => p.startsWith('/listings') || p.startsWith('/category') || p.startsWith('/grad') },
  { href: '/stores', label: 'Производители', match: (p: string) => p.startsWith('/stores') },
  { href: '/custom', label: 'Индивидуална изработка', match: (p: string) => p === '/custom' || p === '/requests/new' },
  { href: '/requests', label: 'Отворени заявки', match: (p: string) => p === '/requests' },
  { href: '/studio', label: '3D Studio', match: (p: string) => p.startsWith('/studio') },
  { href: '/guides', label: 'Ръководства', match: (p: string) => p.startsWith('/guides') },
]
const MORE_LINKS = [
  { href: '/help', label: 'Помощен център' },
  { href: '/plans', label: 'За производители' },
]

export function Navbar() {
  const pathname = usePathname()
  const router = useRouter()
  const [user, setUser] = useState<User | null>(null)
  const [hasShop, setHasShop] = useState(false)
  const [activeShop, setActiveShop] = useState(false)
  const [isAdmin, setIsAdmin] = useState(false)
  const [shopChecked, setShopChecked] = useState(false)
  const [dropdownOpen, setDropdownOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const accountClose = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(accountClose.current), [])
  const dropdownRef = useRef<HTMLDivElement>(null)
  const activeUserId = useRef<string | null>(null)
  const lastShopPath = useRef(pathname)
  const [supabase] = useState(createClient)

  // The initial session and subsequent auth changes share the same reset.
  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_, session) => {
      const current = session?.user ?? null
      const id = current?.id ?? null
      if (id !== activeUserId.current) {
        activeUserId.current = id
        setHasShop(false)
        setActiveShop(false)
        setIsAdmin(false)
        setShopChecked(false)
      }
      setUser(current)
    })
    return () => subscription.unsubscribe()
  }, [supabase])

  // Shop and role: one parallel batch whenever the user changes. On navigation we only re-check whether a
  // shop now exists (e.g. right after creating one).
  useEffect(() => {
    if (!user) return
    Promise.all([
      supabase.from('my_shop').select('id, is_active').maybeSingle(),
      supabase.rpc('read_own_profile_settings').maybeSingle<{ role: string }>(),
    ]).then(([shop, profile]) => {
      if (activeUserId.current !== user.id) return
      setHasShop(!!shop.data)
      setActiveShop(shop.data?.is_active === true)
      setShopChecked(true)
      setIsAdmin(!!profile.data?.role && profile.data.role !== 'user')
    })
  }, [supabase, user])

  useEffect(() => {
    if (lastShopPath.current === pathname) return
    lastShopPath.current = pathname
    if (!user || !shopChecked) return
    supabase.from('my_shop').select('id, is_active').maybeSingle()
      .then(({ data }) => { if (activeUserId.current === user.id) { setHasShop(!!data); setActiveShop(data?.is_active === true) } })
  }, [pathname, shopChecked, supabase, user])

  const { feed, replace } = useNotificationFeed(user?.id ?? null, pathname)

  // Close every overlay when the route changes.
  const [lastPath, setLastPath] = useState(pathname)
  if (lastPath !== pathname) {
    setLastPath(pathname)
    setDropdownOpen(false)
    setMenuOpen(false)
    setSearchOpen(false)
  }

  // Account menu: close on outside click and on Escape (focus returns to the trigger).
  useEffect(() => {
    if (!dropdownOpen) return
    function handleClickOutside(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) setDropdownOpen(false)
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key !== 'Escape') return
      setDropdownOpen(false)
      dropdownRef.current?.querySelector<HTMLButtonElement>('button[aria-controls="account-menu"]')?.focus()
    }
    document.addEventListener('mousedown', handleClickOutside)
    document.addEventListener('keydown', handleKey)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      document.removeEventListener('keydown', handleKey)
    }
  }, [dropdownOpen])

  const handleSignOut = async () => {
    setDropdownOpen(false)
    setMenuOpen(false)
    await supabase.auth.signOut()
    router.push('/')
    router.refresh()
  }

  const initials = user?.email?.slice(0, 2).toUpperCase() ?? 'ME'
  const requestHref = '/requests/new'
  const addListingHref = newListingHref({ signedIn: !!user, hasShop: hasShop || !shopChecked })
  const unreadMessages = feed?.unreadMessages ?? 0
  // Makers-to-be see a visible way in; people who already have a shop see the usual links.
  const accountLinks = user ? [
    { href: '/account', label: 'Моят профил', icon: UserIcon },
    { href: '/dashboard/my-orders', label: 'Моите поръчки', icon: Package },
    { href: '/account/requests', label: 'Моите заявки', icon: ClipboardList },
    { href: '/favorites', label: 'Любими', icon: Heart },
    ...(hasShop ? [{ href: '/dashboard', label: 'Табло на магазина', icon: LayoutDashboard }] : []),
    ...(shopChecked && !hasShop ? [{ href: '/plans', label: 'Отвори магазин', icon: Store }] : []),
    { href: '/account/notifications', label: 'Известия', icon: Bell },
    ...(isAdmin ? [{ href: '/admin', label: 'Админ панел', icon: Shield }] : []),
    { href: '/dashboard/settings', label: 'Настройки', icon: Settings },
  ] : []

  return (
    <>
      <header className={'site-header sticky top-0 z-50 border-b border-line bg-white/95 supports-[backdrop-filter]:bg-white/90 supports-[backdrop-filter]:backdrop-blur-sm '+(pathname==='/studio'?studioStyles.nav:'')}>
        <div className="site-header-inner mx-auto flex h-16 w-full max-w-[1640px] items-center gap-3 px-4 sm:px-8 lg:px-10">
          <Link prefetch={false} href="/" aria-label="3DPrintingBG, начало" className="mr-2 shrink-0 rounded-md">
            <Logo dark={pathname==='/studio'} />
          </Link>

          <nav aria-label="Основна навигация" className="hidden min-w-0 flex-1 items-center lg:flex">
            <ul className="flex items-center gap-1">
              <li><ServicesMenu /></li>
              {[
                { href: '/listings', label: 'Обяви' },
                { href: '/studio', label: '3D Studio' },
                PRIMARY_LINKS.find(link => link.href === '/stores')!,
              ].map(link => <li key={link.href}><Link prefetch={false} href={link.href} className={'inline-flex min-h-11 items-center whitespace-nowrap rounded-lg px-2 text-sm font-medium text-ink hover:bg-subtle '+(pathname==='/studio'&&link.href==='/studio'?studioStyles.activeNav:'')}>{link.label}</Link></li>)}
            </ul>
          </nav>

          <div className="ml-auto flex min-w-0 items-center gap-1 sm:gap-1.5">
            {user && activeShop && <Link prefetch={false} href={addListingHref} aria-label="Нова обява"
              className="inline-flex min-h-11 shrink-0 items-center justify-center gap-1 rounded-lg bg-gold px-2 text-sm font-semibold text-white hover:bg-gold-hover sm:px-3">
              <Plus size={17} aria-hidden="true" /><span className="hidden whitespace-nowrap sm:inline">Нова обява</span>
            </Link>}
            <Tooltip label="Търсене">
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label="Търсене"
              className="inline-flex size-11 items-center justify-center rounded-lg text-ink transition-colors hover:bg-subtle"
            >
              <Search size={19} strokeWidth={1.75} aria-hidden="true" />
            </button>

            </Tooltip>

            {user && (
              <>
                <Tooltip label="Съобщения" className="hidden md:inline-flex">
                <Link prefetch={false}
                  href="/messages"
                  aria-label={unreadMessages > 0 ? `Съобщения, ${unreadMessages} непрочетени` : 'Съобщения'}
                  aria-current={pathname.startsWith('/messages') ? 'page' : undefined}
                  className="relative hidden size-10 items-center justify-center rounded-lg text-ink transition-colors hover:bg-subtle md:inline-flex"
                >
                  <MessageCircle size={19} strokeWidth={1.75} aria-hidden="true" />
                  <CountBadge count={unreadMessages} label="Непрочетени съобщения" />
                </Link>
                </Tooltip>
                <NotificationBell feed={feed} pathname={pathname} onChange={replace} />
              </>
            )}

            <Tooltip label="Любими" className="hidden sm:inline-flex">
            <Link prefetch={false} href="/favorites" aria-label="Любими" className="hidden size-10 items-center justify-center rounded-lg text-ink hover:bg-subtle sm:inline-flex">
              <Heart size={21} strokeWidth={1.75} aria-hidden="true" />
            </Link>
            </Tooltip>
            <Tooltip label="Количка"><CartButton /></Tooltip>

            {user ? (
              <>
                <div className="relative hidden md:block" ref={dropdownRef}
                  onPointerEnter={event => {
                    if (event.pointerType === 'mouse') {
                      clearTimeout(accountClose.current)
                      setDropdownOpen(true)
                    }
                  }}
                  onPointerLeave={event => {
                    if (event.pointerType === 'mouse') accountClose.current = setTimeout(() => setDropdownOpen(false), 160)
                  }}
                  onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setDropdownOpen(false) }}>
                  <Tooltip label="Моят профил">
                  <button
                    type="button"
                    onClick={() => setDropdownOpen(o => !o)}
                    aria-controls="account-menu"
                    aria-expanded={dropdownOpen}
                    aria-label="Моят профил"
                    className={cn(
                      'ml-1 inline-flex h-10 items-center gap-1.5 rounded-lg border border-line pl-1 pr-2 transition-colors hover:border-line-strong',
                      dropdownOpen && 'border-line-strong bg-subtle',
                    )}
                  >
                    <span className="inline-flex size-8 items-center justify-center rounded-md bg-sand text-[11px] font-semibold tracking-wide text-ink">
                      {initials}
                    </span>
                    <ChevronDown size={14} aria-hidden="true"
                      className={cn('text-muted transition-transform duration-200', dropdownOpen && 'rotate-180')} />
                  </button>

                  </Tooltip>
                  {dropdownOpen && (
                    <div id="account-menu"
                      className="absolute right-0 mt-2 w-64 overflow-hidden rounded-xl border border-line bg-white shadow-overlay">
                      <div className="border-b border-line px-4 py-3">
                        <p className="text-xs text-muted">Влязъл си като</p>
                        <p className="truncate text-sm font-medium text-ink">{user.email}</p>
                      </div>
                      <div className="p-1.5">
                        {accountLinks.map(item => (
                          <Link prefetch={false} key={item.href} href={item.href} onClick={() => setDropdownOpen(false)} className="dropdown-item">
                            <item.icon size={16} aria-hidden="true" />
                            <span className="flex-1">{item.label}</span>
                          </Link>
                        ))}
                      </div>
                      <div className="border-t border-line p-1.5">
                        <button type="button" role="menuitem" onClick={handleSignOut} className="dropdown-item text-danger!">
                          <LogOut size={16} aria-hidden="true" className="text-danger!" />
                          Изход
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div className="hidden items-center gap-1 md:flex">
                <Link prefetch={false} href="/login" className="inline-flex h-10 items-center rounded-lg px-3 text-sm font-semibold text-ink hover:bg-subtle">Вход</Link>
                <Link prefetch={false} href="/register" className="inline-flex h-10 items-center rounded-lg bg-gold px-4 text-sm font-semibold text-white hover:bg-gold-hover">Регистрация</Link>
              </div>
            )}

            <button
              type="button"
              onClick={() => setMenuOpen(true)}
              aria-label="Меню"
              aria-expanded={menuOpen}
              className="inline-flex size-11 items-center justify-center rounded-lg text-ink transition-colors hover:bg-subtle lg:hidden"
            >
              <Menu size={20} strokeWidth={1.75} aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      {/* Search: the same suggestions as on the home page, available from every page */}
      <Dialog open={searchOpen} onClose={() => setSearchOpen(false)} title="Търсене" align="top"
        description="Изделия, материали и категории в каталога.">
        <SearchBar autoFocus inlineSuggestions onNavigate={() => setSearchOpen(false)} />
      </Dialog>

      {/* Mobile and tablet menu */}
      <Dialog open={menuOpen} onClose={() => setMenuOpen(false)} title="Меню" variant="sheet">
        <nav aria-label="Мобилна навигация" className="flex flex-col gap-6">
          <button type="button" onClick={() => { setMenuOpen(false); setSearchOpen(true) }}
            className="flex h-11 items-center gap-2 rounded-lg border border-line px-3 text-left text-[15px] text-muted">
            <Search size={17} aria-hidden="true" /> Търсене в каталога
          </button>

          <ButtonLink prefetch={false} href={requestHref} variant="accent" size="lg" className="w-full" onClick={() => setMenuOpen(false)}
            trailing={<ArrowRight size={16} aria-hidden="true" />}>
            Заяви изработка
          </ButtonLink>

          <ul className="flex flex-col">
            {PRIMARY_LINKS.map(link => (
              <li key={link.href}>
                <Link prefetch={false} href={link.href} onClick={() => setMenuOpen(false)}
                  aria-current={link.match(pathname) ? 'page' : undefined}
                  className="flex items-center justify-between border-b border-line py-3.5 text-base font-medium text-ink">
                  {link.label}
                  <ArrowRight size={16} className="text-muted" aria-hidden="true" />
                </Link>
              </li>
            ))}
            {MORE_LINKS.map(link => (
              <li key={link.href}>
                <Link prefetch={false} href={link.href} onClick={() => setMenuOpen(false)}
                  aria-current={pathname === link.href ? 'page' : undefined}
                  className="flex items-center justify-between border-b border-line py-3.5 text-[15px] text-muted">
                  {link.label}
                  <ArrowRight size={16} className="text-muted" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>

          {user ? (
            <div>
              <p className="eyebrow mb-2 text-muted!">Профил</p>
              <p className="mb-2 truncate text-sm text-muted">{user.email}</p>
              <div className="-mx-2.5 flex flex-col">
                {activeShop && <Link prefetch={false} href={addListingHref} onClick={() => setMenuOpen(false)} className="dropdown-item sm:hidden">
                  <Plus size={16} aria-hidden="true" /> Нова обява
                </Link>}
                <Link prefetch={false} href="/messages" onClick={() => setMenuOpen(false)} className="dropdown-item">
                  <MessageCircle size={16} aria-hidden="true" />
                  <span className="flex-1">Съобщения</span>
                  {unreadMessages > 0 && <span className="rounded-md bg-gold-soft px-1.5 py-0.5 font-mono text-[11px] font-medium text-gold">{unreadMessages}</span>}
                </Link>
                {accountLinks.map(item => (
                  <Link prefetch={false} key={item.href} href={item.href} onClick={() => setMenuOpen(false)} className="dropdown-item">
                    <item.icon size={16} aria-hidden="true" />
                    <span className="flex-1">{item.label}</span>
                  </Link>
                ))}
                <button type="button" onClick={handleSignOut} className="dropdown-item text-danger!">
                  <LogOut size={16} aria-hidden="true" className="text-danger!" /> Изход
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <ButtonLink prefetch={false} href="/login" variant="secondary" onClick={() => setMenuOpen(false)}>Вход</ButtonLink>
              <ButtonLink prefetch={false} href="/register" variant="primary" onClick={() => setMenuOpen(false)}>Регистрация</ButtonLink>
            </div>
          )}
        </nav>
      </Dialog>

      {/* Mobile bottom navigation with the central "order" action */}
      <nav aria-label="Бърза навигация"
        className={'pb-safe fixed inset-x-0 bottom-0 z-50 border-t border-line bg-white/95 backdrop-blur-sm md:hidden '+(pathname==='/studio'?studioStyles.studioBottom:'')}>
        <ul className="mx-auto grid h-16 max-w-md grid-cols-5 items-stretch">
          {[
            { href: '/', icon: Home, label: 'Начало', active: pathname === '/' },
            { href: '/listings', icon: LayoutGrid, label: 'Каталог', active: pathname.startsWith('/category') || pathname.startsWith('/listings') },
            { href: requestHref, icon: PencilRuler, label: 'Поръчай', active: pathname.startsWith('/requests'), primary: true },
            { href: '/messages', icon: MessageCircle, label: 'Съобщения', active: pathname.startsWith('/messages') },
            { href: user ? '/account' : '/login', icon: UserIcon, label: 'Профил', active: pathname.startsWith('/account') || pathname.startsWith('/dashboard') || pathname.startsWith('/admin') || pathname === '/login' },
          ].map(item => (
            <li key={item.label} className="flex">
              <Link prefetch={false}
                href={item.href}
                aria-current={item.active ? 'page' : undefined}
                aria-label={item.label === 'Съобщения' && unreadMessages > 0 ? `Съобщения, ${unreadMessages} непрочетени` : undefined}
                className={cn(
                  'relative flex flex-1 flex-col items-center justify-center gap-1 text-[11px] font-medium',
                  item.active ? 'text-ink' : 'text-muted',
                )}
              >
                {item.label === 'Съобщения' && unreadMessages > 0 && (
                  <span aria-hidden="true" className="absolute top-1.5 left-1/2 ml-2 flex h-4 min-w-4 items-center justify-center rounded-full bg-gold px-1 text-[10px] font-semibold text-white">{unreadMessages > 9 ? '9+' : unreadMessages}</span>
                )}
                {item.primary ? (
                  <span className="-mt-1 inline-flex size-9 items-center justify-center rounded-lg bg-gold text-white shadow-raised">
                    <item.icon size={18} strokeWidth={1.9} aria-hidden="true" />
                  </span>
                ) : (
                  <item.icon size={20} strokeWidth={item.active ? 2 : 1.6} aria-hidden="true" />
                )}
                <span className={cn(item.primary && 'text-gold')}>{item.label}</span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </>
  )
}
