import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import QRCode from 'qrcode'

const sql = name => readFileSync(new URL('../supabase/production/' + name, import.meta.url), 'utf8')
const owner = '00000000-0000-4000-8000-000000000001'
const buyer = '00000000-0000-4000-8000-000000000002'
const token = '00000000-0000-4000-8000-000000000003'
const code = 'abcdef0123456789abcdef0123456789'
test('referral reporting preserves legacy attribution and protects ownership and conversions', async () => {
  const db = new PGlite()
  const q = async (s, p) => (await db.query(s, p)).rows
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role;
      create schema auth; grant usage on schema auth to authenticated;
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid',true),'')::uuid $$;
      create table auth.users(id uuid primary key, created_at timestamptz default now(), email_confirmed_at timestamptz);
      create table public.shops(id uuid primary key, owner_id uuid, slug text, is_active boolean, seller_onboarding_pending boolean default false);
      create table public.categories(id uuid primary key, slug text);
      create table public.listings(id uuid, title text, created_at timestamptz, shop_id uuid, category_id uuid, is_active boolean, is_request_order boolean);
      insert into auth.users(id,email_confirmed_at) values ('${owner}',now()),('${buyer}',now());
      insert into shops values ('00000000-0000-4000-8000-000000000004','${owner}','shop',true,false),
        ('00000000-0000-4000-8000-000000000005','${buyer}','buyer-shop',true,false);`)
    await db.exec(sql('007-01-growth.sql'))
    await q('insert into growth_referral_codes(user_id,code) values ($1,$2)', [owner,code])
    await db.exec(sql('011-01-referral-program.sql'))
    assert.equal((await q('select growth_record_referral_view($1,$2,$3,$4) ok',[code,'buyer-shop',null,token]))[0].ok,false)
    assert.equal((await q('select growth_record_referral_view($1,$2,$3,$4) ok',[code,'shop',owner,token]))[0].ok,false)
    assert.equal((await q('select growth_record_referral_view($1,$2,$3,$4) ok',[code,'shop',null,token]))[0].ok,true)
    assert.equal((await q('select growth_record_referral_view($1,$2,$3,$4) ok',[code,'shop',null,token]))[0].ok,false)
    await db.exec("set role authenticated; select set_config('test.uid','" + buyer + "',false)")
    await assert.rejects(q('select * from public.growth_referral_visit_tokens'), /permission denied/)
    assert.equal((await q('select growth_claim_referral_with_visit($1,$2) ok',[code,token]))[0].ok,true)
    assert.equal((await q('select growth_claim_referral_with_visit($1,$2) ok',[code,token]))[0].ok,false)
    const mine = (await q('select growth_my_referral_summary() s'))[0].s
    assert.equal(mine.registrations,0)
    await db.exec("select set_config('test.uid','" + owner + "',false)")
    const s = (await q('select growth_my_referral_summary() s'))[0].s
    assert.equal(s.visits,1); assert.equal(s.shopVisits,1); assert.equal(s.conversions,1)
    assert.equal(s.registrations,1); assert.equal(s.confirmed,1); assert.equal(s.publicShops,1)
    await assert.rejects(q('select growth_referral_admin()'), /permission denied/)
    await db.exec('reset role')
    assert.equal((await q('select growth_referral_admin() s'))[0].s.total.registrations,1)
  } finally { await db.close() }
})
test('local QR encoders produce print-ready PNG and SVG', async () => {
  const url = 'https://www.3dprintingbg.com/stores/shop?ref=' + code
  const png = await QRCode.toBuffer(url,{type:'png',width:2048,margin:4})
  const svg = await QRCode.toString(url,{type:'svg',margin:4})
  assert.equal(png.readUInt32BE(16),2048)
  assert.match(svg,/<svg/); assert.match(svg,/<path/)
})
