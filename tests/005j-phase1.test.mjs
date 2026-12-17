import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import { PGlite } from '@electric-sql/pglite'

// Mission 005J Phase 1: GPSR validation, ranking description vs the real queries, and the column-level/RLS access model on real PostgreSQL.
const load = file => {
  const code = ts.transpileModule(readFileSync(new URL('../src/lib/' + file + '.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  const exports = {}
  runInNewContext(code, { exports, require: () => ({}) })
  return exports
}
const gpsr = load('foundation/gpsr'), ranking = load('ranking-info')

test('GPSR input is validated and required fields are reported', () => {
  const full = { manufacturer_name: 'A', manufacturer_address: 'B', manufacturer_email: 'a@b.bg', responsible_person: '', product_identifier: 'SKU-1', safety_warnings: '' }
  assert.equal(JSON.stringify(gpsr.gpsrMissing(gpsr.parseGpsr(full))), '[]')
  assert.equal(JSON.stringify(gpsr.gpsrMissing(gpsr.parseGpsr({ ...full, product_identifier: ' ' }))), '["product_identifier"]')
  assert.equal(gpsr.parseGpsr({ ...full, manufacturer_email: 'nope' }), null)
  assert.equal(gpsr.parseGpsr({ ...full, safety_warnings: 'x'.repeat(2001) }), null)
  assert.equal(gpsr.parseGpsr({ ...full, manufacturer_name: 5 }), null)
  assert.equal(gpsr.parseGpsr('x'), null)
  assert.equal(gpsr.parseGpsr({ ...full, evil: 'x' }).evil, undefined, 'unknown keys are dropped')
})

test('the public ranking description matches the real catalog queries', () => {
  const page = readFileSync(new URL('../src/app/(main)/listings/page.tsx', import.meta.url), 'utf8')
  for (const [key, snippets] of [
    ['newest', ["case 'newest'", "order('created_at', { ascending: false })"]],
    ['price-asc', ["case 'price-asc'", "order('price', { ascending: true })"]],
    ['price-desc', ["case 'price-desc'", "order('price', { ascending: false })"]],
    ['popular', ["case 'popular'", "order('view_count', { ascending: false })"]],
    ['default', ["order('promo_rank', { ascending: false }).order('created_at', { ascending: false })"]],
  ]) {
    assert.ok(ranking.RANKING_SORTS.some(s => s.key === key), key + ' is described')
    for (const sn of snippets) assert.ok(page.includes(sn), `${key}: real query contains ${sn}`)
  }
  assert.equal(ranking.RANKING_SORTS.length, 5, 'no undocumented sort order')
})

test('Phase 1 SQL: column privileges, my_shop, listings policy, GPSR, legal documents', {
  skip: ['001_initial', '004_admin_and_lifecycle'].every(f => existsSync(new URL(`../supabase/migrations/${f}.sql`, import.meta.url))) ? false : 'requires the project’s private baseline migrations',
}, async t => {
  const db = new PGlite()
  t.after(() => db.close())
  const one = async (q, a) => (await db.query(q, a)).rows[0]
  const rows = async (q, a) => (await db.query(q, a)).rows
  const as = async (role, uid, fn) => { await db.exec(`set role ${role}; select set_config('test.uid','${uid ?? ''}',false)`); try { return await fn() } finally { await db.exec('reset role') } }
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls; create schema auth;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create table auth.users(id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb);
    create function uuid_generate_v4() returns uuid language sql as $$ select gen_random_uuid() $$;
    grant usage on schema auth, public to anon, authenticated, service_role;`)
  await db.exec('alter default privileges in schema public grant all on tables to anon, authenticated, service_role')
  for (const f of ['001_initial', '004_admin_and_lifecycle']) await db.exec(readFileSync(new URL(`../supabase/migrations/${f}.sql`, import.meta.url), 'utf8').replace(/^create extension .*$/gmi, ''))
  // columns that exist in Production/Sandbox but not in the minimal baseline
  await db.exec(`alter table shops add column if not exists stripe_connect_charges_enabled boolean default false, add column if not exists stripe_connect_account_id text,
    add column if not exists billing_interval text, add column if not exists plan_starts_at timestamptz, add column if not exists verified_at timestamptz, add column if not exists top_at timestamptz;`)
  const mk = async (n, role = 'user') => {
    const { id } = await one(`insert into auth.users(email) values('u${n}@fixture.invalid') returning id`)
    await db.query('insert into profiles(id,email,role) values($1,$2,$3) on conflict (id) do update set role=$3', [id, `u${n}@fixture.invalid`, role]); return id
  }
  const a = await mk(1), b = await mk(2)
  const { id: shopA } = await one("insert into shops(owner_id,name,slug,phone,eik,vat_number,company_address,stripe_customer_id,stripe_connect_account_id,stripe_connect_charges_enabled) values($1,'A','a','0888','123','BG1','addr','cus_x','acct_x',true) returning id", [a])
  await one("insert into shops(owner_id,name,slug) values($1,'B','b') returning id", [b])
  const { id: cat } = await one("select id from categories limit 1").catch(() => ({}))
  const { id: listing } = await one(`insert into listings(shop_id,title,description,price,category_id,images) values($1,'T','D',10,$2,'{}') returning id`, [shopA, cat ?? null])
  await db.exec(readFileSync(new URL('../supabase/production/005j-00-foundation.sql', import.meta.url), 'utf8'))
  const sql = readFileSync(new URL('../supabase/production/005j-01-public-access.sql', import.meta.url), 'utf8')
  await db.exec(sql); await db.exec(sql) // idempotent
  const sql2 = readFileSync(new URL('../supabase/production/005j-02-owner-id-protection.sql', import.meta.url), 'utf8')
  await db.exec(sql2); await db.exec(sql2) // idempotent

  const must = async (role, uid, q, re) => as(role, uid, async () => assert.rejects(db.query(q), re ?? /permission denied/, `${role}: ${q}`))
  const can = async (role, uid, q) => as(role, uid, async () => (await rows(q)))
  // EXPAND state (D37): the previous site version must keep working: nothing is withdrawn yet
  for (const col of ['*', 'owner_id', 'plan_id', 'stripe_customer_id']) { await can('authenticated', b, `select ${col} from shops`); await can('anon', null, `select ${col} from shops`) }
  assert.equal((await can('authenticated', a, 'select count(*)::int c from my_shop'))[0].c, 1, 'the new views already work in the expand state')
  const sql3 = readFileSync(new URL('../supabase/production/005j-08-contract-shops-columns.sql', import.meta.url), 'utf8')
  await db.exec(sql3); await db.exec(sql3) // CONTRACT step, idempotent
  for (const col of ['*', 'owner_id', 'plan_id', 'vat_number', 'company_address', 'stripe_customer_id', 'stripe_connect_account_id', 'billing_interval', 'plan_expires_at']) {
    if (col !== 'owner_id') await must('authenticated', b, `select ${col} from shops`)
    await must('anon', null, `select ${col} from shops`)
  }
  await must('anon', null, 'select owner_id from shops')
  await must('authenticated', b, 'select owner_id from shops') // withdrawn from every browser role (005j-02)
  assert.equal((await one("select count(*)::int c from pg_policies where schemaname='public' and tablename<>'shops' and (qual ~ 'owner_id' or with_check ~ 'owner_id')")).c, 0, 'no policy reads shops.owner_id as the caller')
  // seller/buyer visibility through the rewritten policies (orders/conversations/order_items/request_offers)
  for (const tb of ['orders', 'conversations', 'messages']) await can('authenticated', b, `select count(*) from ${tb}`)
  assert.equal((await can('anon', null, 'select id,name,slug,city,phone,eik,stripe_connect_charges_enabled from shops')).length, 2, 'public columns stay readable')
  // the anonymous catalog still works through the rewritten owner policy
  assert.equal((await can('anon', null, 'select l.id, s.name from listings l join shops s on s.id=l.shop_id')).length, 1, 'anon reads listings joined with public shop columns')
  await as('authenticated', a, async () => { await db.query("update listings set title='T2' where id=$1", [listing]) })
  await as('authenticated', b, async () => assert.equal((await db.query("update listings set title='X' where id=$1", [listing])).affectedRows, 0, 'a stranger cannot update the listing'))
  assert.equal((await one('select title from listings where id=$1', [listing])).title, 'T2', 'the owner still manages the listing')
  // my_shop: only the caller's row, all columns
  assert.deepEqual((await can('authenticated', a, 'select name, vat_number, stripe_customer_id from my_shop')).map(r => r.name), ['A'])
  assert.equal((await can('authenticated', b, 'select name from my_shop'))[0].name, 'B')
  await must('anon', null, 'select * from my_shop')
  // owner update still works with column-level SELECT (RLS + column privileges)
  await as('authenticated', a, async () => { const r = await db.query("update shops set description='hello' where id=$1", [shopA]); assert.equal(r.affectedRows, 1) })
  await as('authenticated', b, async () => assert.equal((await db.query("update shops set description='x' where id=$1", [shopA])).affectedRows, 0))
  // public view has no private columns and no badge while the rule is off
  const v = (await can('anon', null, "select * from shops_public where slug='a'"))[0]
  for (const k of ['owner_id', 'vat_number', 'plan_id', 'stripe_customer_id', 'company_address']) assert.ok(!(k in v), k)
  assert.equal(v.seller_type, null)
  // contract rollback restores the old browser reads, then the contract is applied again
  await db.exec(readFileSync(new URL('../supabase/production/005j-08-rollback.sql', import.meta.url), 'utf8'))
  await can('authenticated', b, 'select owner_id, plan_id from shops'); await can('anon', null, 'select * from shops')
  await db.exec(sql3)
  await must('anon', null, 'select owner_id from shops')
  // rules: new rules exist and are disabled
  assert.equal((await one("select count(*) c from legal_rules where enabled")).c, 0)
  assert.equal((await one("select count(*) c from legal_rules where key in ('seller_type_form','seller_status_before_order','ranking_transparency')")).c, 3)
  // GPSR: public read, owner-only write
  await as('authenticated', a, async () => { await db.query("insert into listing_gpsr(listing_id, manufacturer_name) values($1,'Maker')", [listing]) })
  await as('authenticated', b, async () => assert.rejects(db.query("insert into listing_gpsr(listing_id, manufacturer_name) values($1,'Evil') on conflict (listing_id) do update set manufacturer_name='Evil'", [listing]), /row-level security|policy/))
  assert.equal((await can('anon', null, 'select manufacturer_name from listing_gpsr'))[0].manufacturer_name, 'Maker')
  await must('anon', null, "insert into listing_gpsr(listing_id) values('00000000-0000-0000-0000-000000000000')")
  // legal documents: drafts are never visible to the public or owners
  await db.query("insert into legal_documents(slug,version,title,body) values('terms',1,'T','draft body')")
  await db.query("insert into legal_documents(slug,version,title,body,status,published_at) values('privacy',1,'P','b','published',now())")
  assert.deepEqual((await can('anon', null, 'select slug from legal_documents')).map(r => r.slug), ['privacy'])
  assert.deepEqual((await can('authenticated', a, 'select slug from legal_documents')).map(r => r.slug), ['privacy'])
  await must('authenticated', a, "update legal_documents set status='published', published_at=now()")
  await db.query("update profiles set role='operator' where id=$1", [b])
  assert.equal((await can('authenticated', b, 'select slug from legal_documents')).length, 2, 'staff see drafts')
  await assert.rejects(db.query("insert into legal_documents(slug,version,title,body,status) values('x-doc',1,'T','b','published')"), /violates check/, 'published needs a date')
  // Production guard
  await db.exec("set printingbg.supabase_project_ref='gyzjiwuaczfjrkztwjzm'")
  await assert.rejects(db.exec(sql), /not approved for Production/)
  await db.exec('rollback')
  await assert.rejects(db.exec(sql2), /not approved for Production/)
})
