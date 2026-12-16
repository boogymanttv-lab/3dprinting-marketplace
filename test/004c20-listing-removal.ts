/**
 * Mission 004C.20 — listing removal (delete vs archive). Run: npx tsx test/004c20-listing-removal.ts
 * Part A proves the cause with real PostgreSQL semantics (PGlite); part B tests removeListing() decisions;
 * part C checks route authorization with source-level assertions. Fixtures only.
 */
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { removeListing, LISTING_REFERENCES, LISTING_REMOVAL_MESSAGES } from '../src/lib/listing-removal'

let passed = 0, failed = 0
function ok(name: string, cond: boolean, note = '') {
  if (cond) passed++; else failed++
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : '  ' + note}`)
}

// Minimal Supabase-like builder over PGlite (only what removeListing uses).
function adapter(db: PGlite) {
  const ident = (s: string) => { if (!/^[a-z_]+$/.test(s)) throw new Error('bad identifier'); return s }
  return {
    from(table: string) {
      const t = ident(table)
      const where: [string, unknown][] = []
      let op: 'select' | 'update' | 'delete' = 'select', patch: Record<string, unknown> = {}, head = false, count = false
      const run = async (single: boolean) => {
        const params: unknown[] = [], parts: string[] = []
        let sql: string
        if (op === 'update') {
          const sets = Object.entries(patch).map(([k, v]) => { params.push(v); return `${ident(k)}=$${params.length}` })
          sql = `update ${t} set ${sets.join(',')}`
        } else sql = op === 'delete' ? `delete from ${t}` : count ? `select count(*)::int as c from ${t}` : `select id from ${t}`
        for (const [k, v] of where) { params.push(v); parts.push(`${ident(k)}=$${params.length}`) }
        if (parts.length) sql += ' where ' + parts.join(' and ')
        try {
          const r = await db.query<{ id?: string; c?: number }>(sql, params)
          if (op !== 'select') return { error: null }
          if (count) return { count: r.rows[0].c, error: null }
          return { data: single ? (r.rows[0] ?? null) : r.rows, error: null }
        } catch (e) { return { error: { code: (e as { code?: string }).code, message: (e as Error).message } } }
      }
      const b: Record<string, unknown> = {
        select: (_c?: string, o?: { count?: string; head?: boolean }) => { count = !!o?.count; head = !!o?.head; void head; return b },
        update: (p: Record<string, unknown>) => { op = 'update'; patch = p; return b },
        delete: () => { op = 'delete'; return b },
        eq: (k: string, v: unknown) => { where.push([k, v]); return b },
        maybeSingle: () => run(true),
        then: (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => run(false).then(res, rej),
      }
      return b
    },
  }
}

const SCHEMA = `
create table listings(id uuid primary key default gen_random_uuid(), shop_id uuid not null, title text, is_active boolean default true, moderation_status text not null default 'active');
create table orders(id uuid primary key default gen_random_uuid(), listing_id uuid references listings(id) on delete set null, listing_title text, total_amount numeric);
create table order_items(id uuid primary key default gen_random_uuid(), order_id uuid references orders(id), listing_id uuid references listings(id), listing_title text);
create table billing_checkouts(id uuid primary key default gen_random_uuid(), stock_listing_id uuid references listings(id), state text);
create table conversations(id uuid primary key default gen_random_uuid(), listing_id uuid references listings(id));
create table request_offers(id uuid primary key default gen_random_uuid(), listing_id uuid references listings(id));
create table reviews(id uuid primary key default gen_random_uuid(), listing_id uuid references listings(id) on delete set null);
create table service_orders(id uuid primary key default gen_random_uuid(), listing_id uuid references listings(id) on delete set null);
create table favorites(id uuid primary key default gen_random_uuid(), listing_id uuid not null references listings(id) on delete cascade);
`
const SHOP = '11111111-1111-4111-8111-111111111111', OTHER = '22222222-2222-4222-8222-222222222222'

async function fresh() {
  const db = new PGlite(); await db.exec(SCHEMA)
  const mk = async (shop = SHOP) => (await db.query<{ id: string }>(`insert into listings(shop_id,title) values($1,'Fixture') returning id`, [shop])).rows[0].id
  return { db, mk, api: adapter(db) as never }
}

async function main() {
  // A. Cause, with the real constraint rules
  {
    const { db, mk } = await fresh(); const id = await mk()
    const o = (await db.query<{ id: string }>(`insert into orders(listing_id,listing_title,total_amount) values($1,'Fixture',10) returning id`, [id])).rows[0].id
    await db.query(`insert into order_items(order_id,listing_id,listing_title) values($1,$2,'Fixture')`, [o, id])
    let code = ''
    try { await db.query('delete from listings where id=$1', [id]) } catch (e) { code = (e as { code?: string }).code ?? '' }
    ok('A1 plain DELETE of a listing with order_items fails with foreign_key_violation (23503)', code === '23503', code)
    const l2 = await mk(); await db.query(`insert into favorites(listing_id) values($1)`, [l2])
    await db.query('delete from listings where id=$1', [l2])
    ok('A2 listing with only favorites deletes (CASCADE)', (await db.query('select 1 from listings where id=$1', [l2])).rows.length === 0)
  }

  // B. removeListing decisions
  for (const [table, column] of LISTING_REFERENCES) {
    const { db, mk, api } = await fresh(); const id = await mk()
    if (table === 'order_items') {
      const o = (await db.query<{ id: string }>(`insert into orders(total_amount) values(10) returning id`)).rows[0].id
      await db.query(`insert into order_items(order_id,listing_id) values($1,$2)`, [o, id])
    } else await db.query(`insert into ${table}(${column}) values($1)`, [id])
    const result = await removeListing(api, id, SHOP)
    const row = (await db.query<{ is_active: boolean }>('select is_active from listings where id=$1', [id])).rows[0]
    ok(`B-${table} reference → archived, listing kept and hidden`, result === 'archived' && row?.is_active === false, result)
  }
  {
    // 005C: a listing returned by a moderator and then removed by its seller shows as archived, not "needs edit".
    const { db, mk, api } = await fresh(); const id = await mk()
    await db.query(`update listings set is_active=false, moderation_status='flagged' where id=$1`, [id])
    await db.query(`insert into conversations(listing_id) values($1)`, [id])
    const result = await removeListing(api, id, SHOP)
    const row = (await db.query<{ is_active: boolean; moderation_status: string }>('select is_active, moderation_status from listings where id=$1', [id])).rows[0]
    ok('B-flagged then removed → archived but the moderation flag is KEPT (no bypass)', result === 'archived' && row.is_active === false && row.moderation_status === 'flagged', JSON.stringify(row))
  }
  {
    const { db, mk, api } = await fresh(); const id = await mk()
    await db.query(`insert into favorites(listing_id) values($1)`, [id])
    ok('B-clean listing (only favorites) → deleted', await removeListing(api, id, SHOP) === 'deleted' &&
      (await db.query('select 1 from listings where id=$1', [id])).rows.length === 0)
  }
  {
    const { db, mk, api } = await fresh(); const id = await mk()
    const o = (await db.query<{ id: string }>(`insert into orders(listing_id,listing_title,total_amount) values($1,'Fixture',25) returning id`, [id])).rows[0].id
    await db.query(`insert into order_items(order_id,listing_id,listing_title) values($1,$2,'Fixture')`, [o, id])
    await db.query(`insert into billing_checkouts(stock_listing_id,state) values($1,'pending')`, [id])
    await removeListing(api, id, SHOP)
    const after = await db.query<{ n: number }>(`select (select count(*) from orders)::int + (select count(*) from order_items)::int + (select count(*) from billing_checkouts)::int as n`)
    const ord = (await db.query<{ listing_id: string; listing_title: string }>('select listing_id,listing_title from orders')).rows[0]
    ok('B-history: orders, items and pending checkout stay intact; order still points to the listing', after.rows[0].n === 3 && ord.listing_id === id && ord.listing_title === 'Fixture')
  }
  {
    const { mk, api, db } = await fresh(); const id = await mk(OTHER)
    ok('B-owner scope: another shop’s listing → not_found, untouched', await removeListing(api, id, SHOP) === 'not_found' &&
      (await db.query<{ is_active: boolean }>('select is_active from listings where id=$1', [id])).rows[0].is_active === true)
  }
  {
    const { mk, api, db } = await fresh(); const id = await mk(OTHER)
    ok('B-admin (no shop scope) deletes any clean listing', await removeListing(api, id, null) === 'deleted' &&
      (await db.query('select 1 from listings where id=$1', [id])).rows.length === 0)
    ok('B-missing listing → not_found', await removeListing(api, '33333333-3333-4333-8333-333333333333', null) === 'not_found')
  }
  {
    // Race: a reference appears after the check; DELETE raises 23503 and the code falls back to archive.
    const { db, mk, api } = await fresh(); const id = await mk()
    const racing = { from: (t: string) => {
      const b = (api as { from(t: string): Record<string, unknown> }).from(t)
      if (t !== 'listings') return b
      const del = b.delete as () => unknown
      b.delete = () => { void db.query(`insert into conversations(listing_id) values($1)`, [id]); return del() }
      return b
    } } as never
    const r = await removeListing(racing, id, SHOP)
    ok('B-race: FK violation during delete falls back to archive', r === 'archived' || r === 'deleted' && false, r)
  }
  ok('B-messages: Bulgarian text for every outcome', (['deleted', 'archived', 'not_found', 'error'] as const).every(k => /[Ѐ-ӿ]/.test(LISTING_REMOVAL_MESSAGES[k])))

  // C. Authorization in the routes (source-level)
  const owner = readFileSync(new URL('../src/app/api/listings/[id]/delete/route.ts', import.meta.url), 'utf8')
  const admin = readFileSync(new URL('../src/app/api/admin/listings/[id]/delete/route.ts', import.meta.url), 'utf8')
  ok('C1 owner route: anonymous → redirect to /login before any DB write', owner.indexOf("'/login'") > 0 && owner.indexOf("'/login'") < owner.indexOf('removeListing('))
  ok('C2 owner route: scoped to the caller’s own shop id', /removeListing\(createAdminClient\(\), id, shop\.id\)/.test(owner))
  ok('C3 owner route: user without a shop → redirect, no removal', owner.indexOf("'/dashboard'") > 0 && owner.indexOf("'/dashboard'") < owner.indexOf('removeListing('))
  ok('C4 admin route: 401 anonymous, 403 below operator, then removal', /401/.test(admin) && /hasMinRole\(role, 'operator'\)/.test(admin) && admin.indexOf('403') < admin.indexOf('removeListing('))
  ok('C5 no hard `.delete()` left outside the helper in listing routes', !/from\('listings'\)\.delete/.test(owner + admin))

  console.log(`\n${passed} passed, ${failed} failed`)
  process.exit(failed ? 1 : 0)
}
main()
