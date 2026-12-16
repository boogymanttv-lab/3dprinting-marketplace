import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import { PGlite } from '@electric-sql/pglite'

// Mission 005J Phase 0: U1/U6 seller profiles, G6 public/private split, R10/G9 audit log, G1 consent register. Real SQL on PGlite, no mocks.
const load = file => {
  const code = ts.transpileModule(readFileSync(new URL('../src/lib/foundation/' + file + '.ts', import.meta.url), 'utf8'),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  const exports = {}
  runInNewContext(code, { exports, require: () => ({ CONSENT_TEXT_VERSION: 'v' }) })
  return exports
}
const consent = load('consent'), seller = load('seller')
const SHOP = '11111111-2222-3333-4444-555555555555', DECL = '99999999-2222-3333-4444-555555555555'

test('validators reject malformed or unsafe input', () => {
  const ok = { visitorId: 'abcdefghijklmnop1234', purposes: ['analytics'], decision: 'denied', textVersion: 'v1', source: 'banner' }
  assert.ok(consent.parseConsentInput(ok))
  for (const bad of [null, 'x', { ...ok, visitorId: 'short' }, { ...ok, purposes: [] }, { ...ok, purposes: ['x'] }, { ...ok, decision: 'maybe' },
    { ...ok, source: 'api' }, { ...ok, textVersion: 'a b' }, { ...ok, purposes: ['analytics', 'advertising', 'personalization', 'marketing_email', 'x'] }])
    assert.equal(consent.parseConsentInput(bad), null)
  assert.equal(consent.parseConsentInput({ ...ok, ip: '1.2.3.4' }).ip, undefined, 'no IP field is carried')
  const d = { shopId: SHOP, declarationId: DECL, sellerType: 'trader_company', declaredTrader: true }
  assert.ok(seller.parseDeclareInput(d))
  assert.ok(seller.parseDeclareInput({ ...d, sellerType: 'hobbyist', declaredTrader: false }))
  assert.equal(seller.parseDeclareInput({ ...d, sellerType: 'hobbyist' }), null, 'a hobbyist cannot be a trader')
  assert.equal(seller.parseDeclareInput({ ...d, declaredTrader: false }), null, 'a trader type must declare trader')
  assert.equal(seller.parseDeclareInput({ ...d, shopId: 'x' }), null)
  assert.equal(seller.parseDeclareInput({ ...d, sellerType: 'unset' }), null)
})

test('Phase 0 SQL: additive migration, RLS, audit, consent, public view', {
  skip: ['001_initial', '004_admin_and_lifecycle'].every(f => existsSync(new URL(`../supabase/migrations/${f}.sql`, import.meta.url))) ? false : 'requires the project’s private baseline migrations',
}, async t => {
  const db = new PGlite()
  t.after(() => db.close())
  const one = async (q, a) => (await db.query(q, a)).rows[0]
  const rows = async (q, a) => (await db.query(q, a)).rows
  const as = async (role, uid, fn) => {
    await db.exec(`set role ${role}; select set_config('test.uid', '${uid ?? ''}', false)`)
    try { return await fn() } finally { await db.exec('reset role') }
  }
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls; create schema auth;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create table auth.users(id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb);
    create function uuid_generate_v4() returns uuid language sql as $$ select gen_random_uuid() $$;
    grant usage on schema auth, public to anon, authenticated, service_role;`)
  await db.exec('alter default privileges in schema public grant all on tables to anon, authenticated, service_role; alter default privileges in schema public grant usage on sequences to anon, authenticated, service_role') // Supabase defaults
  for (const f of ['001_initial', '004_admin_and_lifecycle']) await db.exec(readFileSync(new URL(`../supabase/migrations/${f}.sql`, import.meta.url), 'utf8').replace(/^create extension .*$/gmi, ''))
    const mk = async (n, role = 'user') => {
    const { id } = await one(`insert into auth.users(email) values('u${n}@fixture.invalid') returning id`)
    await db.query("insert into profiles(id,email,role) values($1,$2,$3) on conflict (id) do update set role=$3", [id, `u${n}@fixture.invalid`, role])
    return id
  }
  const a = await mk(1), b = await mk(2), op = await mk(3, 'operator'), admin = await mk(4, 'super_admin')
  const { id: shopA } = await one("insert into shops(owner_id,name,slug,phone,eik,company_name,stripe_customer_id) values($1,'A','a','0888','123','Firm','cus_secret') returning id", [a])
  const { id: shopB } = await one("insert into shops(owner_id,name,slug) values($1,'B','b') returning id", [b])
  const before = await one('select count(*) c, sum(length(coalesce(phone,\'\'))) p from shops')

  const sql = readFileSync(new URL('../supabase/production/005j-00-foundation.sql', import.meta.url), 'utf8')
  await db.exec(sql)
  await db.exec(sql) // idempotent
  assert.deepEqual(await one('select count(*) c, sum(length(coalesce(phone,\'\'))) p from shops'), before, 'existing shop data untouched')

  // U6: every existing shop is unset/unconfirmed; nothing auto-classified, nothing hidden
  assert.deepEqual(await rows("select seller_type, verification_status, declared_trader from seller_profiles"), Array(2).fill({ seller_type: 'unset', verification_status: 'unconfirmed', declared_trader: null }))
  assert.equal((await one('select count(*) c from shops where is_active')).c, 2)
  const { id: shopC } = await one("insert into shops(owner_id,name,slug) values($1,'C','c') returning id", [await mk(5)])
  assert.equal((await one('select verification_status v from seller_profiles where shop_id=$1', [shopC])).v, 'unconfirmed', 'new shops get a row')
  assert.equal((await one("select count(*) c from legal_rules where enabled")).c, 0, 'every unconfirmed legal rule is disabled')

  // Production guard
  await db.exec("set printingbg.supabase_project_ref='gyzjiwuaczfjrkztwjzm'")
  await assert.rejects(db.exec(sql), /not approved for Production/)
  await db.exec("rollback; reset printingbg.supabase_project_ref")

  // U1: declarations are versioned, immutable and INACTIVE until published
  const { id: decl } = await one("insert into legal_declarations(kind,version,body) values('seller_type',1,'text v1') returning id")
  await assert.rejects(db.query("update legal_declarations set body='x' where id=$1", [decl]), /immutable/)
  await assert.rejects(db.query('delete from legal_declarations where id=$1', [decl]), /never deleted/)
  await as('authenticated', a, async () => {
    await assert.rejects(db.query("select seller_declare($1,'hobbyist',false,$2)", [shopA, decl]), /no_active_declaration/)
    assert.equal((await rows('select * from legal_declarations')).length, 0, 'an inactive declaration is not visible to users')
  })
  await db.query('update legal_declarations set active=true where id=$1', [decl])
  await as('authenticated', a, async () => {
    assert.equal((await rows('select * from legal_declarations')).length, 1)
    await assert.rejects(db.query("select seller_declare($1,'hobbyist',false,$2)", [shopB, decl]), /not_shop_owner/)
    await assert.rejects(db.query("select seller_declare($1,'bogus',false,$2)", [shopA, decl]), /invalid_seller_type/)
    await db.query("select seller_declare($1,'trader_individual',true,$2)", [shopA, decl])
    // the owner can never confirm himself or edit the profile directly
    await assert.rejects(db.query("update seller_profiles set verification_status='confirmed' where shop_id=$1", [shopA]), /permission denied/)
    await assert.rejects(db.query("insert into seller_declarations(shop_id,user_id,declaration_id,seller_type,declared_trader) values($1,$2,$3,'hobbyist',false)", [shopA, a, decl]), /permission denied/)
    assert.equal((await rows('select * from seller_profiles')).length, 1, 'RLS: only the own shop profile is visible')
  })
  assert.deepEqual(await one("select seller_type, verification_status, declared_trader from seller_profiles where shop_id=$1", [shopA]),
    { seller_type: 'trader_individual', verification_status: 'unconfirmed', declared_trader: true })
  await assert.rejects(db.query("update seller_declarations set seller_type='hobbyist'"), /append-only/)
  await as('authenticated', op, async () => assert.equal((await rows('select * from seller_profiles')).length, 3, 'staff can read all'))
  await as('authenticated', b, async () => assert.equal((await rows('select * from seller_declarations')).length, 0))

  // R10/G9: audit log
  await assert.rejects(db.query("select audit_record(null,'x','seller.test','shop','1','ok','{\"email\":\"a@b.c\"}')"), /not allowed/)
  await assert.rejects(db.query("select audit_record(null,'x','seller.test','shop','1','ok','{\"api_key\":\"x\"}')"), /not allowed/)
  await db.query("select audit_record($1,'operator','seller.test','shop','1','ok','{\"from\":\"a\",\"count\":2}')", [op])
  await assert.rejects(db.query('update audit_log set outcome=\'error\''), /append-only/)
  await assert.rejects(db.query('delete from audit_log'), /append-only/)
  await assert.rejects(db.query('truncate audit_log'), /append-only/)
  await as('authenticated', a, async () => {
    assert.equal((await rows('select * from audit_log')).length, 0, 'normal users read no audit rows')
    await assert.rejects(db.query("select audit_record(null,'x','seller.test','shop','1')"), /permission denied/)
    await assert.rejects(db.query("insert into audit_log(action,entity_type) values('seller.test','shop')"), /permission denied/)
  })
  await as('authenticated', op, async () => assert.ok((await rows('select * from audit_log')).length >= 1))
  await as('service_role', null, async () => {
    await db.query("select seller_set_verification($1,'pending','docs requested',$2,'operator')", [shopA, op])
  })
  assert.equal((await one("select verification_status v from seller_profiles where shop_id=$1", [shopA])).v, 'pending')
  assert.equal((await one("select count(*) c from audit_log where action='seller.verification'")).c, 1, 'the status change is audited in the same transaction')
  await as('authenticated', a, async () => assert.rejects(db.query("select seller_set_verification($1,'confirmed','x',$2,'user')", [shopA, a]), /permission denied/))

  // G1: consent register — refusals and withdrawals are recorded, not only grants; no IP/UA columns
  const cols = (await rows("select column_name from information_schema.columns where table_name='consent_records'")).map(r => r.column_name)
  assert.ok(!cols.some(c => /ip|agent|email|phone/.test(c)), 'no personal columns: ' + cols)
  const V = 'visitorid_1234567890'
  await as('service_role', null, async () => {
    assert.equal((await one("select consent_record($1,null,array['analytics'],'denied','v1','banner') n", [V])).n, 1)
    assert.equal((await one("select consent_record($1,null,array['analytics'],'denied','v1','banner') n", [V])).n, 0, 'identical consecutive decision is not stored twice')
    await db.query("select consent_record($1,null,array['analytics'],'granted','v1','settings')", [V])
    await db.query("select consent_record($1,null,array['analytics'],'withdrawn','v1','settings')", [V])
  })
  assert.deepEqual((await rows("select decision from consent_records order by id")).map(r => r.decision), ['denied', 'granted', 'withdrawn'])
  await assert.rejects(db.query("update consent_records set decision='granted'"), /append-only/)
  await assert.rejects(db.query('delete from consent_records'), /append-only/)
  await assert.rejects(db.query("select consent_record(null,null,array['analytics'],'denied','v1','banner')"), /subject_or_visitor_required/)
  await assert.rejects(db.query("select consent_record('bad',null,array['analytics'],'denied','v1','banner')"), /violates check/)
  await as('anon', null, async () => {
    await assert.rejects(db.query("select consent_record('visitorid_zzzzzzzzzz',null,array['analytics'],'denied','v1','banner')"), /permission denied/)
    await assert.rejects(db.query('select * from consent_records'), /permission denied/)
  })
  await as('service_role', null, async () => {
    await db.query("select consent_record(null,$1,array['marketing_email'],'granted','v1','account')", [a])
  })
  await as('authenticated', a, async () => assert.equal((await rows('select * from consent_records')).length, 1, 'a user reads only own consent rows'))
  await as('authenticated', admin, async () => assert.equal((await rows('select * from consent_records')).length, 4, 'only super_admin reads all'))
  await db.query('delete from auth.users where id=$1', [a]).catch(() => {})
  // rate limit per visitor
  await as('service_role', null, async () => {
    const W = 'visitorid_rate_00000'
    for (let i = 0; i < 20; i++) await db.query("select consent_record($1,null,array['analytics'],$2,'v1','banner')", [W, i % 2 ? 'denied' : 'granted'])
    await assert.rejects(db.query("select consent_record($1,null,array['analytics'],'granted','v1','banner')", [W]), /rate_limited/)
  })

  // G6: private details are owner-only; the public view exposes no private/Stripe columns and no badge while the rule is off
  await as('authenticated', a, async () => {
    await db.query("insert into shop_private(shop_id,legal_name,tin) values($1,'Name','TIN1')", [shopA])
    assert.equal((await rows('select * from shop_private')).length, 1)
    await assert.rejects(db.query("insert into shop_private(shop_id,legal_name) values($1,'X')", [shopB]), /row-level security/)
  })
  await as('authenticated', b, async () => assert.equal((await rows('select * from shop_private')).length, 0, 'another user sees nothing'))
  await as('anon', null, async () => {
    await assert.rejects(db.query('select * from shop_private'), /permission denied/)
    const v = await rows('select * from shops_public where slug=$1', ['a'])
    assert.equal(v.length, 1)
    const keys = Object.keys(v[0])
    for (const k of ['owner_id', 'phone', 'eik', 'vat_number', 'company_name', 'company_address', 'stripe_customer_id', 'stripe_subscription_id', 'plan_id'])
      assert.ok(!keys.includes(k), k + ' must not be public')
    assert.equal(v[0].seller_type, null, 'badge hidden while show_seller_badge is disabled')
  })
  await db.query("update legal_rules set enabled=true where key='show_seller_badge'")
  await as('anon', null, async () => assert.equal((await one("select seller_type t from shops_public where slug='a'")).t, 'trader_individual'))
  await as('authenticated', a, async () => {
    await assert.rejects(db.query("update legal_rules set enabled=true where key='dac7_reporting'"), /permission denied/)
    await assert.rejects(db.query("insert into legal_declarations(kind,version,body) values('seller_type',2,'x')"), /permission denied/)
  })
})
