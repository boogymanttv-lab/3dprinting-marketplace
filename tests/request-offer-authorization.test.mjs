import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { PGlite } from '@electric-sql/pglite'

test('hardened request acceptance requires the authenticated buyer and preserves valid acceptance', async t => {
  const db = new PGlite()
  t.after(() => db.close())
  const buyer = randomUUID()
  const other = randomUUID()
  const request = randomUUID()
  const offer = randomUUID()
  const shop = randomUUID()
  const sql = readFileSync(new URL('../supabase/production/004c-05-restrict-request-offer-acceptance.sql',import.meta.url), 'utf8')
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema auth;
    grant usage on schema auth to authenticated;
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
    $$;
    create table public.listings (id uuid primary key default gen_random_uuid(), shop_id uuid,
      category_id uuid, title text, description text, price numeric, currency text, quantity int,
      condition text, images text[], city text, is_active bool, is_request_order bool);
    create table public.requests (id uuid primary key, buyer_id uuid, status text, accepted_offer_id uuid,
      category_id uuid, title text, description text, quantity int, image_url text, city text, updated_at timestamptz);
    create table public.request_offers (id uuid primary key, request_id uuid references public.requests(id),
      shop_id uuid, price numeric, currency text, status text, message text, listing_id uuid);
    create function public.accept_request_offer(uuid) returns uuid language sql as $$ select null::uuid $$;
    grant execute on function public.accept_request_offer(uuid) to anon,authenticated,service_role;
    set printingbg.supabase_project_ref='gyzjiwuaczfjrkztwjzm';
  `)
  await db.exec(sql)
  const { rows:[catalog] } = await db.query(`select
    to_regclass('public.billing_live_configuration') is null as standalone,
    pg_get_userbyid(proowner) as owner,
    has_function_privilege('service_role',oid,'execute') as service_exec
    from pg_proc where oid = 'public.accept_request_offer(uuid)'::regprocedure`)
  assert.deepEqual(catalog,{ standalone:true,owner:'postgres',service_exec:false })
  await db.query("insert into public.requests (id,buyer_id,status,title,description) values ($1,$2,'open','Fixture','Synthetic')",[request,buyer])
  await db.query("insert into public.request_offers (id,request_id,shop_id,price,status) values ($1,$2,$3,10,'pending')",[offer,request,shop])
  const accept = () => db.query('select public.accept_request_offer($1) as id',[offer])
  await db.exec('set role anon')
  await assert.rejects(accept(), error => error.code === '42501')
  await db.exec('reset role; set role authenticated')
  await assert.rejects(accept(), error => error.code === '42501')
  await db.query("select set_config('request.jwt.claim.sub',$1,false)",[other])
  await assert.rejects(accept(), error => error.code === '42501')
  await db.exec('reset role')
  assert.equal((await db.query('select count(*)::int as n from public.listings')).rows[0].n,0)
  await db.exec('set role authenticated')
  await db.query("select set_config('request.jwt.claim.sub',$1,false)",[buyer])
  const { rows:[result] } = await accept()
  assert.match(result.id,/^[a-f0-9-]{36}$/)
  await db.exec('reset role')
  const { rows:[accepted] } = await db.query('select status, listing_id from public.request_offers where id=$1',[offer])
  assert.deepEqual(accepted,{ status:'accepted', listing_id:result.id })
})
