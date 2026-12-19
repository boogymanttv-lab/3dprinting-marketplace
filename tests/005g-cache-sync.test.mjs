import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

// Mission 005G (cache synchronisation): every write that changes what visitors see must invalidate the cached public pages.
const src = file => readFileSync(new URL('../src/' + file, import.meta.url), 'utf8')
function load(file, modules) {
  const code = ts.transpileModule(src(file + '.ts'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  const exports = {}
  runInNewContext(code, { exports, console, require: name => { assert.ok(name in modules, name); return modules[name] } }, { filename: file })
  return exports
}
function sync(throwOn) {
  const calls = []
  const api = load('lib/cache-sync', { 'next/cache': {
    revalidateTag: (tag, profile) => { if (throwOn === 'tag') throw new Error('boom'); calls.push(['tag', tag, profile]) },
    revalidatePath: (path, type) => { if (throwOn === 'path') throw new Error('boom'); calls.push(['path', path, type]) },
  } })
  return { api, calls }
}

test('syncPublicListings expires the listing and shop tags immediately and every dependent page', () => {
  const { api, calls } = sync()
  const result = api.syncPublicListings({ listingId: '11111111-1111-4111-8111-111111111111' })
  assert.deepEqual(calls.filter(c => c[0] === 'tag').map(c => c[1]).sort(), ['public-listings', 'public-shops'])
  assert.ok(calls.filter(c => c[0] === 'tag').every(c => c[2].expire === 0), 'tags are expired now, not served stale once')
  const paths = calls.filter(c => c[0] === 'path').map(c => c[1])
  for (const p of ['/', '/listings', '/stores', '/stores/[slug]', '/category/[slug]', '/grad/[slug]', '/listings/[id]', '/sitemap.xml', '/listings/11111111-1111-4111-8111-111111111111'])
    assert.ok(paths.includes(p), 'invalidates ' + p)
  assert.equal(result.failed, 0)
})

test('a malformed listing id is never turned into a path, and a failing invalidation does not throw', () => {
  const { api, calls } = sync()
  api.syncPublicListings({ listingId: '../../etc' })
  assert.ok(!calls.some(c => c[1].includes('etc')))
  for (const mode of ['tag', 'path']) {
    const s = sync(mode)
    assert.doesNotThrow(() => s.api.syncPublicListings({ listingId: '11111111-1111-4111-8111-111111111111' }))
    assert.ok(s.api.syncPublicListings().failed > 0)
  }
})

test('every cached query that reads listings carries the invalidation tags', () => {
  for (const [file, keys] of [['app/page.tsx', ['home-featured-v2', 'home-showcase-v2']], ['app/(main)/listings/page.tsx', ['catalog-count', 'catalog-results', 'catalog-facets']], ['app/stores/page.tsx', ['maker-shop-ids']]]) {
    const text = src(file)
    for (const key of keys) assert.match(text, new RegExp(`\\['${key}'\\], \\{[^}]*tags: \\[[^\\]]*LISTINGS_TAG`), `${file} ${key}`)
  }
})

test('every server path that changes a listing or its visibility calls the synchronisation after the write', () => {
  const routes = [
    'app/api/listings/[id]/toggle-active/route.ts', 'app/api/listings/[id]/delete/route.ts', 'app/api/listings/sync/route.ts',
    'app/api/admin/listings/[id]/approve/route.ts', 'app/api/admin/listings/[id]/flag/route.ts', 'app/api/admin/listings/[id]/update/route.ts',
    'app/api/admin/listings/[id]/delete/route.ts', 'app/api/admin/listings/[id]/purge/route.ts',
    'app/api/dashboard/plan-transition/choose/route.ts', 'app/api/dashboard/plan-transition/reactivate/route.ts',
    'app/api/orders/route.ts', 'app/api/cron/expire-plans/route.ts', 'lib/plan-limits.ts', 'lib/plans/notifications.ts',
  ]
  for (const file of routes) assert.match(src(file), /syncPublicListings\(/, file)
})

test('the seller\'s browser asks for synchronisation after creating or editing, and the endpoint is owner-only', () => {
  for (const file of ['app/dashboard/listings/new/page.tsx', 'app/dashboard/listings/[id]/edit/page.tsx']) {
    const text = src(file)
    assert.match(text, /await syncListingCaches\(/, file)
    assert.ok(text.indexOf('syncListingCaches(') < text.lastIndexOf('router.push('), 'sync happens before navigating: ' + file)
    assert.match(text, /router\.refresh\(\)/, file)
  }
  const route = src('app/api/listings/sync/route.ts')
  assert.match(route, /Unauthorized/); assert.match(route, /eq\('shop_id', shop\.id\)/); assert.match(route, /UUID\.test/)
})

test('caching is not switched off: no global force-dynamic on the public pages', () => {
  for (const file of ['app/page.tsx', 'app/(main)/listings/page.tsx', 'app/(main)/listings/[id]/page.tsx', 'app/stores/page.tsx', 'app/sitemap.ts'])
    assert.doesNotMatch(src(file), /dynamic\s*=\s*'force-dynamic'/, file)
  for (const file of ['app/page.tsx', 'app/(main)/listings/page.tsx', 'app/(main)/listings/[id]/page.tsx', 'app/sitemap.ts']) assert.match(src(file), /export const revalidate = \d+/, file)
})
