import { createServerClient, type CookieOptions } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'

// Каноничен домейн — тези дублиращи хостове (vercel.app, apex без www)
// се пренасочват (301) тук, за да няма дублирано съдържание в Google.
const CANONICAL_HOST = 'www.3dprintingbg.com'
const DUPLICATE_HOSTS = new Set([
  '3dprintingbg.com',
  '3dprinting-marketplace.vercel.app',
])

// Домейн заключване — публичният repo (Fiverr портфолио) не е лицензиран
// за деплойване на друг домейн. Ако някой клонира кода и го пусне другаде,
// вместо реалния сайт вижда блокираща страница. Локална разработка
// (localhost) винаги е позволена. Умишлено твърдо закодирано тук, а не в
// .env — иначе клонираният deploy просто ще си сложи свой env и ще мине.
function isLockedOutHost(host: string): boolean {
  if (host === CANONICAL_HOST || DUPLICATE_HOSTS.has(host)) return false
  if (host.startsWith('localhost') || host.startsWith('127.0.0.1')) return false
  return true
}

const BLOCK_HTML = `<!DOCTYPE html>
<html lang="bg">
  <head>
    <meta charset="utf-8" />
    <meta name="robots" content="noindex" />
    <title>Недостъпно</title>
  </head>
  <body style="font-family: sans-serif; background: #FFFFFF; color: #0A0A0A; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; text-align: center; padding: 24px;">
    <div style="max-width: 440px;">
      <h1 style="font-size: 20px; margin-bottom: 10px;">Този код не е лицензиран за този домейн</h1>
      <p style="color: #5F5E59; line-height: 1.5;">
        Този проект е публикуван като портфолио пример и не е лицензиран за
        деплойване на друг домейн. Живата версия е на
        <a href="https://www.3dprintingbg.com" style="color: #7A5A1E;">3dprintingbg.com</a>.
      </p>
    </div>
  </body>
</html>`

const RETIRE_SERVICE_WORKER = `self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', event => event.waitUntil((async () => {
  await self.registration.unregister()
  for (const key of await caches.keys()) await caches.delete(key)
  for (const client of await self.clients.matchAll({ type: 'window' })) client.navigate(client.url)
})()))
`

export async function proxy(request: NextRequest) {
  const host = request.headers.get('host') ?? ''

  // Vercel Cron — защитено с CRON_SECRET в самия route, не минава през host/auth логиката
  if (request.nextUrl.pathname.startsWith('/api/cron/')) return NextResponse.next()

  if (DUPLICATE_HOSTS.has(host)) {
    // A browser that registered the old service worker on this host checks /sw.js for updates; a redirect there is an error for it
    // ("An unknown error occurred when fetching the script"). Answer with a worker that removes itself and its caches, once, and reloads
    // the open tabs (which then follow the normal redirect to the canonical host).
    if (request.nextUrl.pathname === '/sw.js') {
      return new NextResponse(RETIRE_SERVICE_WORKER, { status: 200, headers: { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache, max-age=0' } })
    }
    const url = new URL(request.url)
    url.host = CANONICAL_HOST
    url.protocol = 'https'
    return NextResponse.redirect(url, 301)
  }

  if (isLockedOutHost(host)) {
    return new NextResponse(BLOCK_HTML, {
      status: 403,
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    })
  }

  // Мрежова заявка към Supabase Auth на всяка страница е най-честата причина за бавно
  // първо зареждане. Затова:
  //  - посетители без сесия (няма auth cookie) не викат Supabase изобщо;
  //  - публичните страници само опресняват сесията локално (getSession чете cookie-то
  //    и ходи в мрежата само ако токенът е изтекъл);
  //  - защитените пътища (/dashboard, /open-shop) продължават да проверяват през getUser.
  const pathname = request.nextUrl.pathname
  const isProtected = ['/dashboard', '/open-shop'].some(p => pathname.startsWith(p))
  const hasAuthCookie = request.cookies.getAll().some(c => c.name.startsWith('sb-') && c.name.includes('auth-token'))

  if (!hasAuthCookie) {
    if (isProtected) {
      const url = request.nextUrl.clone()
      url.pathname = '/login'
      url.search = ''
      url.searchParams.set('redirectTo', pathname + request.nextUrl.search)
      return NextResponse.redirect(url)
    }
    return NextResponse.next({ request })
  }

  let supabaseResponse = NextResponse.next({ request })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet: { name: string; value: string; options: CookieOptions }[]) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
          supabaseResponse = NextResponse.next({ request })
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          )
        },
      },
    }
  )

  if (isProtected) {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) {
      const url = request.nextUrl.clone()
      url.pathname = '/login'
      url.search = ''
      url.searchParams.set('redirectTo', pathname + request.nextUrl.search)
      return NextResponse.redirect(url)
    }
  } else {
    await supabase.auth.getSession()
  }

  return supabaseResponse
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)'],
}
