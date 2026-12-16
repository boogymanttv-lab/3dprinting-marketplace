// Mission 005G — cache synchronisation, Sandbox only. Runs against a running OPTIMISED PRODUCTION build (not `next dev`) of the Sandbox
// project, e.g. http://localhost:3106. A public visitor (no cookies) polls the public pages while a seller creates/edits/archives/restores/deletes
// a temporary listing. Prints, per action and per page, how many seconds passed until the page showed the new state.
// Needs: PG_MODULE_DIR (pg), UI_SESSION=file:///…/ui-session.mjs, review accounts file. Env: BASE (default http://localhost:3106), LIMIT_S (default 150).
// Creating and editing are done by the seller's browser through Supabase directly; the browser then calls /api/listings/sync. The test does the same.
import fs from 'fs'; import { createRequire } from 'module'; import { parseEnv } from 'node:util'
const require = createRequire((process.env.PG_MODULE_DIR || process.cwd()) + '/package.json'); const pg = require('pg')
const env = parseEnv(fs.readFileSync('.env.development.local', 'utf8'))
const url = env.PRINTINGBG_SANDBOX_DATABASE_URL, ref = env.PRINTINGBG_SANDBOX_SUPABASE_REF
if (!url || !ref || !url.includes(ref) || !ref.startsWith('hyhy')) { console.error('Refusing: not the Sandbox database'); process.exit(2) }
const BASE = process.env.BASE || 'http://localhost:3106', LIMIT = Number(process.env.LIMIT_S || 150) * 1000
const { session } = await import(process.env.UI_SESSION)
// One short-lived connection per query: a long polling wait must not depend on an idle connection staying open.
const db = { async query(sql, params) { const c = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } }); c.on('error', () => {}); await c.connect(); try { return await c.query(sql, params) } finally { await c.end().catch(() => {}) } }, end: async () => {} }
const maker = await session('maker')
const shop = (await db.query(`select id, slug from shops where owner_id=$1`, [maker.userId])).rows[0]
const cat = (await db.query(`select id, slug from categories order by sort_order limit 1`)).rows[0]
const TAG = 'CACHE005G-'
let pass = 0, fail = 0
const ok = (c, n) => { if (c) pass++; else fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}`) }
const visitor = async path => { const r = await fetch(BASE + path, { redirect: 'manual', cache: 'no-store' }); return { status: r.status, html: await r.text() } }
const sleep = ms => new Promise(r => setTimeout(r, ms))
const cleanup = async () => { await db.query(`delete from listings where title like $1`, [TAG + '%']) }
const sync = async (body = {}) => (await maker.get('/api/listings/sync', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).status

// Pages a visitor sees. `has(listing)` tells whether the page currently shows the listing in the expected way.
const pages = id => [
  ['home (Подбрана колекция)', '/', r => r.html.includes(id)],
  ['catalog /listings', '/listings', r => r.html.includes(id)],
  ['category page', `/category/${cat.slug}`, r => r.html.includes(id)],
  ['store page', `/stores/${shop.slug}`, r => r.html.includes(id)],
  ['listing page', `/listings/${id}`, r => r.status === 200],
  ['sitemap', '/sitemap.xml', r => r.html.includes(id)],
]
async function warm(id) { for (let i = 0; i < 2; i++) { await Promise.all(pages(id).map(([, p]) => visitor(p))); await sleep(300) } }

// Waits until every page shows the expected state; returns seconds per page (null = not within the limit).
async function measure(label, id, expectShown, hooks = {}) {
  const list = pages(id), seen = new Map(), t0 = Date.now()
  if (hooks.after) await hooks.after()
  while (seen.size < list.length && Date.now() - t0 < LIMIT) {
    await Promise.all(list.map(async ([name, path, has]) => {
      if (seen.has(name)) return
      const r = await visitor(path)
      if (has(r) === expectShown) seen.set(name, (Date.now() - t0) / 1000)
    }))
    if (seen.size < list.length) await sleep(250)
  }
  const out = Object.fromEntries(list.map(([n]) => [n, seen.get(n) ?? null]))
  console.log(`TIMING ${label}: ` + list.map(([n]) => `${n}=${out[n] === null ? '>' + LIMIT / 1000 + 's' : out[n].toFixed(1) + 's'}`).join(' | '))
  return out
}
const worst = o => Math.max(...Object.values(o).map(v => v ?? Infinity))

try {
  await cleanup()
  const ins = await db.query(`insert into listings (shop_id, category_id, title, description, price, currency, quantity, condition, images, is_active, city) values ($1,$2,$3,'cache test',11.11,'EUR',5,'new','{}',true,'София') returning id`, [shop.id, cat.id, TAG + 'one'])
  const id = ins.rows[0].id
  await db.query(`update listings set is_active=false where id=$1`, [id]); await warm(id) // caches exist for the pages, without the listing
  await db.query(`update listings set is_active=true where id=$1`, [id])

  // 1. create (the seller's browser inserted the row; it now asks the server to synchronise)
  const created = await measure('CREATE ', id, true, { after: () => sync({ listingId: id }) })
  ok(worst(created) <= 5, `after creating, every public page shows the listing within 5 s (worst ${worst(created).toFixed(1)} s)`)

  // 2. edit price
  await db.query(`update listings set price=77.77 where id=$1`, [id])
  const priceShown = r => /77[.,]77/.test(r.html)
  {
    const t0 = Date.now(); await sync({ listingId: id }); let t = null
    while (Date.now() - t0 < LIMIT) { if (priceShown(await visitor('/'))) { t = (Date.now() - t0) / 1000; break } await sleep(250) }
    console.log(`TIMING PRICE : home shows the new price after ${t === null ? '>' + LIMIT / 1000 + 's' : t.toFixed(1) + 's'}`)
    ok(t !== null && t <= 5, 'after editing the price, the home page shows the new price within 5 s')
  }

  // 3. archive through the real seller endpoint
  const arch = await measure('ARCHIVE', id, false, { after: async () => { const r = await maker.get(`/api/listings/${id}/toggle-active`, { method: 'POST' }); ok(r.status === 303 || r.status === 307, 'archive endpoint accepted') } })
  ok(worst(arch) <= 5, `after archiving, the listing disappears from every public page within 5 s (worst ${worst(arch).toFixed(1)} s)`)
  const a = (await db.query(`select is_active, archived_at is not null as archived from listings where id=$1`, [id])).rows[0]
  ok(a.is_active === false && a.archived, 'the listing is archived in the database')

  // 4. re-activate
  const back = await measure('RESTORE', id, true, { after: async () => { await maker.get(`/api/listings/${id}/toggle-active`, { method: 'POST' }) } })
  ok(worst(back) <= 5, `after re-activating, every public page shows the listing within 5 s (worst ${worst(back).toFixed(1)} s)`)

  // 5. hidden by plan limit (database-side change, then the server synchronises, like the transition cycle does)
  await db.query(`update listings set is_active=false, hidden_reason='plan_limit', hidden_at=now() where id=$1`, [id])
  const hid = await measure('LIMIT-HIDE', id, false, { after: () => sync({ listingId: id }) })
  ok(worst(hid) <= 5, `after hiding by plan limit, the listing disappears within 5 s (worst ${worst(hid).toFixed(1)} s)`)
  await db.query(`update listings set is_active=true, hidden_reason=null, hidden_at=null where id=$1`, [id]); await sync({ listingId: id })

  // 6. delete through the real seller endpoint
  const del = await measure('DELETE ', id, false, { after: async () => { await maker.get(`/api/listings/${id}/delete`, { method: 'POST' }) } })
  ok(worst(del) <= 5, `after deleting, the listing disappears from every public page within 5 s (worst ${worst(del).toFixed(1)} s)`)
  ok((await db.query(`select count(*)::int n from listings where id=$1`, [id])).rows[0].n === 0, 'the listing is deleted in the database')

  // 7. the sync endpoint is not open to everybody
  const anon = await fetch(BASE + '/api/listings/sync', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
  ok(anon.status === 401, 'an anonymous caller cannot trigger synchronisation')
} finally { await cleanup(); await db.end() }
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0)
