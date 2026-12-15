import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

function loadTypeScript(file, modules = {}) {
  const source = readFileSync(new URL(`../src/lib/${file}.ts`, import.meta.url), 'utf8')
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
  const exports = {}
  runInNewContext(code, { exports, URLSearchParams, require: name => modules[name] }, { filename: file })
  return exports
}

const { catalogPage, catalogHref, categoryScope, isPublicId, metaDescription } = loadTypeScript('seo')
const { parseCatalogParams, catalogUrl, isFilteredCatalog, legacyHomeCatalogTarget, hasMalformedLegacyCategory } = loadTypeScript('catalog')
const { cityLocation, findCityByName } = loadTypeScript('cities')
const { getSubcategoryCopy, hasSubcategoryEditorial } = loadTypeScript('category-copy')
const { isBlogSchemaUnavailable } = loadTypeScript('blog', { react: { cache: fn => fn } })

test('pagination accepts clean positive integers and preserves encoded filters', () => {
  assert.equal(catalogPage(undefined), 1)
  assert.equal(catalogPage('2'), 2)
  for (const invalid of ['', '0', '-1', '01', '2x', '1e2', '1.5', ['1', '2'], '9007199254740992']) {
    assert.equal(catalogPage(invalid), null)
  }
  assert.equal(catalogHref('/', {}, 1), '/')
  assert.equal(catalogHref('/', { q: 'a & b', sub: 'fdm' }, 2), '/?q=a+%26+b&sub=fdm&page=2')
})

test('catalog parameters accept only real filters and legacy home URLs map to /listings', () => {
  assert.deepEqual({ ...parseCatalogParams({}) }, {})
  assert.deepEqual({ ...parseCatalogParams({ min: '', max: '', q: ' pla ' }) }, { q: 'pla' })
  assert.deepEqual({ ...parseCatalogParams({ min: '20', max: '5,5' }) }, { min: 5.5, max: 20 })
  for (const invalid of [{ material: 'gold' }, { sort: 'cheap' }, { condition: 'mint' }, { min: '-1' }, { max: '1e3' }, { city: 'Со фия' }, { q: ['a', 'b'] }]) {
    assert.equal(parseCatalogParams(invalid), null, JSON.stringify(invalid))
  }
  assert.equal(isFilteredCatalog({}), false)
  assert.equal(isFilteredCatalog({ sort: 'newest' }), true)
  assert.equal(catalogUrl({}, 1), '/listings')
  assert.equal(catalogUrl({ sort: 'price-asc', q: 'a & b', material: 'pla' }, 2), '/listings?q=a+%26+b&material=pla&sort=price-asc&page=2')
  assert.equal(legacyHomeCatalogTarget({}), null)
  assert.equal(legacyHomeCatalogTarget({ deactivated: '1' }), null)
  // Old pages held 15 items, new pages 24: old page N maps to the new page containing its first item.
  assert.equal(hasMalformedLegacyCategory({ category: 'undefined' }), true)
  assert.equal(hasMalformedLegacyCategory({ category: '13' }), true)
  assert.equal(hasMalformedLegacyCategory({ category: 'filament', sub: 'undefined' }), true)
  assert.equal(hasMalformedLegacyCategory({ category: 'filament', sub: 'pla' }), false)
  assert.equal(hasMalformedLegacyCategory({ q: 'pla' }), false)
  assert.equal(legacyHomeCatalogTarget({ page: '2' }), '/listings')
  assert.equal(legacyHomeCatalogTarget({ page: '3' }), '/listings?page=2')
  assert.equal(legacyHomeCatalogTarget({ page: '4' }), '/listings?page=2')
  assert.equal(legacyHomeCatalogTarget({ page: '7' }), '/listings?page=4')
  assert.equal(legacyHomeCatalogTarget({ page: 'abc' }), '/listings?page=abc')
  assert.equal(legacyHomeCatalogTarget({ page: '0' }), '/listings?page=0')
  assert.equal(legacyHomeCatalogTarget({ page: '3', q: 'pla' }), '/listings?q=pla&page=2')
  assert.equal(legacyHomeCatalogTarget({ page: '1' }), '/listings')
  assert.equal(legacyHomeCatalogTarget({ q: 'pla', category: 'filament' }), '/listings?q=pla&category=filament')
  assert.equal(legacyHomeCatalogTarget({ tab: 'stores' }), '/stores')
})

test('category scope rejects unrelated and repeated subcategory values', () => {
  const parent = { id: '1', slug: 'services' }
  const child = { id: '2', slug: 'scanning', parent_id: '1' }
  const unrelated = { id: '3', slug: 'resin', parent_id: '4' }
  const categories = [parent, child, unrelated]
  assert.deepEqual(Array.from(categoryScope(categories, parent, undefined)), [parent, child])
  assert.deepEqual(Array.from(categoryScope(categories, parent, 'scanning')), [child])
  for (const invalid of ['resin', 'services', 'missing', '', ['scanning', 'resin']]) {
    assert.equal(categoryScope(categories, parent, invalid), null)
  }
})

test('empty subcategories need distinct editorial copy to qualify for indexing', () => {
  assert.equal(hasSubcategoryEditorial('uslugi', '3d-dizain'), false)
  assert.equal(hasSubcategoryEditorial('printirati-izdeliq', 'gaming'), false)
  assert.equal(hasSubcategoryEditorial('rezervni-chasti', 'chasti-komponenti'), false)
  assert.equal(hasSubcategoryEditorial('printirati-izdeliq', 'chasti-komponenti'), true)
  assert.match(getSubcategoryCopy('printirati-izdeliq', 'chasti-komponenti', 'Части и компоненти').tips, /чертеж/)
})

test('SEO helpers keep text readable and recognize only the expected absent blog schema', () => {
  assert.equal(cityLocation('Варна'), 'във Варна')
  assert.equal(cityLocation('Шумен'), 'в Шумен')
  assert.equal(findCityByName(' БЛАГОЕВГРАД ')?.slug, 'blagoevgrad')
  assert.equal(findCityByName('Асеновград')?.slug, 'asenovgrad')
  assert.equal(findCityByName('непознат град'), undefined)
  assert.equal(metaDescription('   Печат   по поръчка  ', 15), 'Печат по…')
  assert.equal(isPublicId('00000000-0000-4000-8000-000000000000'), true)
  assert.equal(isPublicId('not-a-uuid'), false)
  assert.equal(isBlogSchemaUnavailable({ code: 'PGRST205', message: "Could not find 'public.blog_posts'" }), true)
  assert.equal(isBlogSchemaUnavailable({ code: 'PGRST205', message: "Could not find 'public.shops'" }), false)
  assert.equal(isBlogSchemaUnavailable({ code: '57014', message: 'query timed out for public.blog_posts' }), false)
})

const origin = process.env.SEO_TEST_ORIGIN
const canonicalOrigin = process.env.SEO_CANONICAL_ORIGIN ?? 'https://www.3dprintingbg.com'
const bot = { 'user-agent': 'Googlebot' }
const invalidId = '00000000-0000-4000-8000-000000000000'
const probe = 'seo-regression-nonexistent-552'
const priority = ['/', '/listings', '/custom', '/how-it-works', '/help', '/stores', '/category/uslugi', '/requests', ...['shumen', 'ruse', 'plovdiv', 'sofia', 'varna'].map(city => `/grad/${city}`)]

async function get(path, headers = {}) {
  const res = await fetch(new URL(path, origin), { redirect: 'manual', headers, signal: AbortSignal.timeout(20000) })
  return { status: res.status, headers: res.headers, html: await res.text() }
}

function canonical(html) {
  const href = html.match(/<link rel="canonical" href="([^"]+)"/i)?.[1]?.replaceAll('&amp;', '&')
  return href && new URL(href).href
}
const robots = html => [...html.matchAll(/<meta name="(?:robots|googlebot)" content="([^"]+)"/gi)].map(match => match[1]).join(', ')
const listingIds = html => new Set([...html.matchAll(/href="\/listings\/([a-f0-9-]+)"/gi)].map(match => match[1]))

test('missing public records and invalid catalog variants return actual 404s', { skip: !origin }, async () => {
  const paths = [
    `/listings/${invalidId}`, `/listings/${probe}`, `/requests/${invalidId}`, `/grad/${probe}`,
    `/category/${probe}`, `/stores/${probe}`, `/blog/${probe}`, `/${probe}`,
    `/category/uslugi?sub=${probe}`, '/category/uslugi?sub=3d-dizain&sub=skanirane',
    '/listings?page=2x', '/listings?page=999999', '/listings?page=1&page=2', '/listings?sub=' + probe,
    '/listings?material=gold', '/listings?sort=cheap', '/stores?type=unknown',
  ]
  for (const path of paths) {
    const { status, html } = await get(path)
    assert.equal(status, 404, path)
    assert.match(robots(html), /\bnoindex\b/, path)
    assert.doesNotMatch(robots(html), /\bindex\b/, path)
  }
})

test('a subcategory left over from another category is dropped by redirect, not indexed', { skip: !origin }, async () => {
  const { status, headers } = await get('/listings?category=uslugi&sub=pla')
  assert.ok([307, 308, 404].includes(status))
  if (status !== 404) assert.equal(new URL(headers.get('location'), origin).search, '?category=uslugi')
})

test('priority pages have server-rendered main headings and their canonical URLs', { skip: !origin }, async () => {
  for (const path of priority) {
    const { status, html } = await get(path, bot)
    assert.equal(status, 200, path)
    assert.equal(canonical(html), canonicalOrigin + path, path)
    assert.match(html.match(/<main[^>]*>(.*?)<\/main>/s)?.[1] ?? '', /<h1(?:\s|>)/, path)
    assert.doesNotMatch(robots(html), /\bnoindex\b/, path)
  }
})

test('public listings link back to their city even without a local shop', { skip: !origin }, async () => {
  for (const slug of ['blagoevgrad', 'asenovgrad']) {
    const path = '/grad/' + slug
    const city = await get(path, bot)
    if (city.status === 404) continue
    assert.equal(city.status, 200, path)
    const [id] = listingIds(city.html)
    if (!id) continue
    const listing = await get('/listings/' + id, bot)
    assert.equal(listing.status, 200)
    const main = listing.html.match(/<main[^>]*>(.*?)<\/main>/s)?.[1] ?? ''
    assert.ok(main.includes(`href="${path}"`), path)
  }
})

test('the catalog moved to /listings: old home catalog URLs redirect permanently', { skip: !origin }, async () => {
  const cases = [['/?page=3', '/listings?page=2'], ['/?q=filament', '/listings?q=filament'], ['/?category=uslugi', '/listings?category=uslugi'], ['/?tab=stores', '/stores']]
  for (const [from, to] of cases) {
    const { status, headers } = await get(from)
    assert.equal(status, 308, from)
    assert.equal(new URL(headers.get('location'), origin).pathname + new URL(headers.get('location'), origin).search, to, from)
  }
})

test('catalog page two has its own canonical, distinct items and crawlable pagination', { skip: !origin }, async () => {
  const [first, second, alias] = await Promise.all(['/listings', '/listings?page=2', '/listings?page=1'].map(path => get(path, bot)))
  assert.equal(canonical(alias.html), canonicalOrigin + '/listings')
  if (!/href="\/listings\?page=2"/.test(first.html)) {
    assert.equal(second.status, 404) // a single page of results: page 2 does not exist
    return
  }
  assert.equal(second.status, 200)
  assert.equal(canonical(second.html), canonicalOrigin + '/listings?page=2')
  assert.match(second.html, /href="\/listings"[^>]*>← Назад/)
  const secondIds = listingIds(second.html)
  assert.ok(secondIds.size)
  assert.ok([...secondIds].every(id => !listingIds(first.html).has(id)))
})

test('utility routes use noindex or a server redirect and remain crawlable as intended', { skip: !origin }, async () => {
  for (const path of ['/cart', '/listings?q=filament', '/listings?material=pla', '/stores?type=makers', '/stores?q=print', '/stores?city=%D0%92%D0%B0%D1%80%D0%BD%D0%B0', '/requests?tab=mine']) {
    const result = await get(path, bot)
    assert.equal(result.status, 200, path)
    assert.match(robots(result.html), /\bnoindex\b/, path)
  }
  const form = await get('/requests/new')
  assert.equal(form.status, 307)
  assert.match(form.headers.get('location') ?? '', /\/login\?redirectTo=\/requests\/new$/)
  const directives = await get('/robots.txt')
  assert.ok(directives.html.includes(`Sitemap: ${canonicalOrigin}/sitemap.xml`))
  assert.doesNotMatch(directives.html, /Disallow: \/(?:cart|login|register|forgot-password|messages|favorites)\b/)
})

test('sitemap and structured data match valid public content', { skip: !origin }, async () => {
  const xml = await get('/sitemap.xml')
  assert.equal(xml.status, 200)
  assert.match(xml.html, /<loc>[^<]+\/grad\/varna<\/loc>/)
  assert.doesNotMatch(xml.html, /<loc>[^<]+\/category\/uslugi<\/loc>\s*<lastmod>/)
  const subcategories = [
    ['uslugi', '3d-dizain'], ['uslugi', 'skanirane'], ['uslugi', 'printnirane-poruchka'],
    ['printirati-izdeliq', 'gaming'], ['printirati-izdeliq', 'phone-accessories'],
    ['printirati-izdeliq', 'chasti-komponenti'],
  ]
  for (const [parent, sub] of subcategories) {
    const path = `/category/${parent}?sub=${sub}`
    const page = await get(path, bot)
    assert.equal(page.status, 200, path)
    assert.equal(canonical(page.html), canonicalOrigin + path, path)
    const eligible = listingIds(page.html).size > 0 || hasSubcategoryEditorial(parent, sub)
    assert.equal(/\bnoindex\b/.test(robots(page.html)), !eligible, path)
    assert.equal(xml.html.includes(`<loc>${canonicalOrigin}${path}</loc>`), eligible, path)
  }
  const firstProduct = xml.html.match(/<loc>[^<]+(\/listings\/[\da-f-]+)<\/loc>/)?.[1]
  assert.ok(firstProduct)
  const product = await get(firstProduct, bot)
  assert.equal(product.status, 200)
  const snippets = [...product.html.matchAll(/<script type="application\/ld\+json">([^<]+)<\/script>/g)]
  const schema = snippets.map(match => JSON.parse(match[1])).find(item => item['@type'] === 'Product')
  assert.ok(schema?.offers)
  assert.equal(schema.offers.hasMerchantReturnPolicy, undefined)
  assert.equal(schema.aggregateRating, undefined)
})
