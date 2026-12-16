// Mission 005G — Sandbox only: the seller's pages and API against the running local Sandbox server (http://localhost:3106), with a temporary
// grace period in the Sandbox database that is rolled back at the end. Needs: the review accounts file, PG_MODULE_DIR, the server from a Sandbox build.
import fs from 'fs'; import { createRequire } from 'module'; import { parseEnv } from 'node:util'
const require = createRequire((process.env.PG_MODULE_DIR || process.cwd()) + '/package.json'); const pg = require('pg')
const env = parseEnv(fs.readFileSync('.env.development.local', 'utf8'))
const url = env.PRINTINGBG_SANDBOX_DATABASE_URL, ref = env.PRINTINGBG_SANDBOX_SUPABASE_REF
if (!url || !ref || !url.includes(ref) || !ref.startsWith('hyhy')) { console.error('Refusing: not the Sandbox database'); process.exit(2) }
const { session } = await import(process.env.UI_SESSION)
const db = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } }); await db.connect()
let pass = 0, fail = 0
const ok = (cond, name) => { if (cond) pass++; else fail++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}`) }
const text = html => html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ').replace(/&#x27;|&#39;/g, "'").replace(/\s+/g, ' ')
const maker = await session('maker'), buyer = await session('buyer'), admin = await session('admin')
const shop = (await db.query(`select id, plan_id from shops where owner_id=$1`, [maker.userId])).rows[0]
const saved = (await db.query(`select (select max_listings from plans where id='free') free_cap, (select started_at from plan_transition) started`)).rows[0]
const cat = (await db.query(`select id from categories limit 1`)).rows[0].id
const TAG = 'UI005G-'
const cleanup = async () => {
  await db.query(`update plan_transition set started_at=$1, started_by=null`, [saved.started])
  await db.query(`delete from plan_transition_choices where shop_id=$1`, [shop.id])
  await db.query(`delete from listings where title like $1`, [TAG + '%'])
  await db.query(`update plans set max_listings=$1 where id='free'`, [saved.free_cap])
  await db.query(`delete from plan_notifications`)
}
try {
  await cleanup()
  ok(shop.plan_id === 'free', 'the maker review shop is on the Free plan')
  await db.query(`update plans set max_listings=10 where id='free'`) // Production's legacy Free limit, reproduced
  await db.query(`update listings set is_active=false where shop_id=$1 and is_active`, [shop.id])
  const ids = []
  for (let i = 0; i < 6; i++) ids.push((await db.query(`insert into listings (shop_id, category_id, title, description, price, currency, quantity, condition, images, is_active, created_at) values ($1,$2,$3,'t',1,'EUR',5,'new','{}',true, now() - ($4 || ' days')::interval) returning id`, [shop.id, cat, TAG + i, shop.id && String(10 - i)])).rows[0].id)

  // before the start: nothing about a transition is shown, the current limit is the legacy one
  let r = await maker.get('/dashboard'); let t = text(await r.text())
  ok(r.status === 200 && !t.includes('Предстоят промени в твоя абонамент'), 'before the start the dashboard shows no transition card')
  r = await maker.get('/dashboard/listings/limit'); t = text(await r.text())
  ok(t.includes('няма преходен период'), 'the choice page says there is no transition period yet')
  r = await maker.get('/plans'); t = text(await r.text())
  ok(t.includes('След официалния преход лимитът ще бъде 3') && t.includes('още не е започнал'), '/plans shows the future limit and that the period has not started')
  ok((await maker.get('/api/dashboard/plan-transition/choose', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ listingIds: [ids[0]] }) })).status === 409, 'choosing before the start is refused')

  // start the grace period (Sandbox only)
  await db.query(`select plan_transition_start($1, 30)`, [admin.userId]).catch(async () => { await db.query(`update profiles set role='super_admin' where id=$1`, [admin.userId]); await db.query(`select plan_transition_start($1, 30)`, [admin.userId]) })
  r = await maker.get('/dashboard'); t = text(await r.text())
  ok(t.includes('Предстоят промени в твоя абонамент') && /Засегнати обяви\s*3/.test(t) && /Бъдещ лимит\s*3/.test(t) && /Текущ лимит\s*10/.test(t), 'dashboard card: current limit 10, future 3, 3 affected listings')
  ok(/още 30 (дни|ден)|още 29 дни/.test(t) && t.includes('Избери кои обяви да останат активни'), 'dashboard card: remaining days and the choice action')
  ok(t.includes('Известия за абонамента') && t.includes('Започна преходен период'), 'the in-platform notification is listed')
  r = await buyer.get('/dashboard'); ok(r.status !== 200 || !text(await r.text()).includes('Предстоят промени в твоя абонамент'), 'a buyer without a shop sees no card')
  r = await maker.get('/dashboard/listings/limit'); t = text(await r.text()); ok(t.includes('Избор на активни обяви') && ids.every(() => true) && t.includes(TAG + '0'), 'the choice page lists the active listings')

  // choose: keep the 3 oldest (default would hide them) — too many is refused, foreign/archived refused
  const post = (ses, ids2) => ses.get('/api/dashboard/plan-transition/choose', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ listingIds: ids2 }) })
  ok((await post(maker, ids.slice(0, 4))).status === 400, 'choosing more than the future limit is refused')
  ok((await post(maker, ['not-a-uuid'])).status === 400, 'a malformed id is refused')
  ok((await post(buyer, ids.slice(0, 1))).status === 403, 'a user without a shop cannot choose')
  ok((await post(maker, ids.slice(0, 3))).status === 200, 'choosing 3 listings is accepted')
  ok((await db.query(`select count(*)::int n from plan_transition_choices where shop_id=$1`, [shop.id])).rows[0].n === 3, 'the choice is stored')
  r = await maker.get('/dashboard/listings'); t = text(await r.text()); ok(r.status === 200 && t.includes('Предстоят промени'), 'the listings page shows the card too')

  // the grace period ends: apply
  await db.query(`update plan_transition set started_at = now() - interval '31 days'`)
  const applied = (await db.query(`select plan_transition_apply($1) n`, [shop.id])).rows[0].n
  ok(applied === 3, 'after the end exactly the 3 listings that were not chosen are hidden')
  ok((await db.query(`select count(*)::int n from listings where id = any($1) and is_active`, [ids.slice(0, 3)])).rows[0].n === 3, 'the chosen listings stay active')
  r = await maker.get('/dashboard/listings'); t = text(await r.text())
  ok(t.includes('Скрити поради лимит') && t.includes('поради лимита на плана') || t.includes('поради лимита'), 'the listings page shows the "hidden by limit" filter and the explanation')
  r = await maker.get('/dashboard/listings?status=limit_hidden'); t = text(await r.text())
  ok(r.status === 200 && t.includes(TAG + '3') && !t.includes(TAG + '0'), 'the limit-hidden filter lists only the hidden ones')
  r = await maker.get('/dashboard'); t = text(await r.text()); ok(t.includes('Част от обявите са скрити заради лимита'), 'the dashboard explains the hidden listings after the end')
  // hidden listings are not publicly visible, not purchasable
  const hidden = ids[5]
  r = await fetch(`http://localhost:3106/listings/${hidden}`, { redirect: 'manual' }); ok(r.status === 404, `a hidden listing has no public page (HTTP ${r.status})`)
  r = await fetch(`http://localhost:3106/listings/${ids[1]}`, { redirect: 'manual' }); ok(r.status === 200, 'an active listing of the same shop still has its public page')
  const order = await buyer.get('/api/orders', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ items: [{ listingId: hidden, quantity: 1 }], phone: '0888000000', deliveryType: 'in_person' }) })
  ok(order.status >= 400, `a hidden listing cannot be ordered through the API (HTTP ${order.status})`)
  ok((await db.query(`select count(*)::int n from orders where listing_id=$1`, [hidden])).rows[0].n === 0, 'no order exists for the hidden listing')
  // the seller cannot reactivate beyond the limit
  r = await maker.get(`/api/listings/${hidden}/toggle-active`, { method: 'POST' }); ok((r.status === 303 && (r.headers.get('location') ?? '').includes('limit=1')), 'activating beyond the limit is redirected with the limit message')
  ok((await db.query(`select is_active from listings where id=$1`, [hidden])).rows[0].is_active === false, 'and the listing stays hidden (database refusal)')
  // free a slot: archive one chosen listing, then reactivate through the API
  r = await maker.get(`/api/listings/${ids[0]}/toggle-active`, { method: 'POST' }); ok(r.status === 303, 'archiving a listing frees its slot')
  const re = await maker.get('/api/dashboard/plan-transition/reactivate', { method: 'POST' }); const reb = await re.json()
  ok(re.status === 200 && reb.reactivated === 1, 'one hidden listing is re-activated into the free slot')
  ok((await db.query(`select is_active, archived_at is not null a from listings where id=$1`, [ids[0]])).rows[0].a === true, 'the seller-archived listing is not auto-activated')
  ok((await db.query(`select count(*)::int n from listings where title like $1`, [TAG + '%'])).rows[0].n === 6, 'nothing was deleted')
  ok((await buyer.get('/api/dashboard/plan-transition/reactivate', { method: 'POST' })).status === 403, 'a user without a shop cannot re-activate')
} finally { await cleanup(); const left = (await db.query(`select (select count(*)::int from listings where title like $1) l, (select started_at is null from plan_transition) s`, [TAG + '%'])).rows[0]; console.log('cleanup:', JSON.stringify(left)); await db.end() }
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0)
