import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'

test('new sellers can save drafts but cannot publish without the current declaration', async t => {
  const db = new PGlite()
  t.after(() => db.close())
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid',true),'')::uuid $$;
    create table profiles(id uuid primary key, role text, is_deactivated boolean);
    create table shops(id uuid primary key, owner_id uuid, slug text, name text, description text, logo_url text,
      banner_url text, city text, phone text, website text, company_name text, eik text, rating numeric,
      review_count int, total_sales numeric, is_active boolean default true, created_at timestamptz,
      verified_at timestamptz, top_at timestamptz, stripe_connect_charges_enabled boolean);
    create table listings(id uuid primary key, shop_id uuid, is_active boolean);
    create table legal_rules(key text primary key, enabled boolean, updated_at timestamptz, updated_by uuid);
    create table legal_declarations(id uuid primary key, kind text, locale text, version int, active boolean);
    create table seller_profiles(shop_id uuid primary key, seller_type text, declared_trader boolean, declaration_id uuid);
    create table seller_declarations(shop_id uuid, user_id uuid, declaration_id uuid, seller_type text, declared_trader boolean);
    create table shop_private(shop_id uuid, legal_name text, legal_address text, tin text, contact_email text);
    create function seller_verification_admin_config(uuid,text,text,uuid,boolean,boolean) returns void language sql as $$ select $$;
    create function seller_declare(uuid,text,boolean,uuid) returns void language sql as $$ select $$;
    create function audit_record(uuid,text,text,text,text,text,jsonb) returns void language sql as $$ select $$;
    create function is_shop_owner(uuid) returns boolean language sql security definer as $$
      select exists(select 1 from shops where id=$1 and owner_id=auth.uid()) $$;
    create view shops_public as select s.id,s.slug,s.name,s.description,s.logo_url,s.banner_url,s.city,s.phone,s.website,
      s.company_name,s.eik,s.rating,s.review_count,s.total_sales,s.is_active,s.created_at,s.verified_at,s.top_at,
      s.stripe_connect_charges_enabled, null::text seller_type, null::boolean declared_trader from shops s;
    insert into legal_rules(key,enabled) values ('seller_type_form',false),('require_seller_declaration',false);
    insert into profiles values ('00000000-0000-0000-0000-000000000001','super_admin',false);
    insert into shops(id,owner_id,is_active) values ('00000000-0000-0000-0000-000000000010','00000000-0000-0000-0000-000000000002',true);
    alter table shops enable row level security;
    create policy all_shops on shops for all to authenticated,anon using (true) with check (true);
    grant select,insert,update on shops,listings to authenticated;
    grant select on shops,shops_public to anon,authenticated;
    grant select on legal_rules to authenticated;
  `)
  await db.exec(readFileSync(new URL('../supabase/production/005p-02-seller-onboarding-publication.sql', import.meta.url), 'utf8'))
  const q = async (sql, args) => (await db.query(sql, args)).rows
  const owner = '00000000-0000-0000-0000-000000000002', shop = '00000000-0000-0000-0000-000000000011'
  const admin = '00000000-0000-0000-0000-000000000001', decl = '00000000-0000-0000-0000-000000000020'
  await q('select seller_onboarding_set_required($1,false)', [admin])
  await assert.rejects(q('select seller_onboarding_set_required($1,true)', [admin]), /active_declaration_required/)
  await db.exec("update legal_rules set enabled=true where key='seller_type_form';")
  await q("insert into legal_declarations values ($1,'seller_type','bg',1,true)", [decl])
  await q('select seller_onboarding_set_required($1,true)', [admin])
  await db.exec("set role authenticated; select set_config('test.uid','" + owner + "',false)")
  await q('insert into shops(id,owner_id,is_active,seller_onboarding_pending) values ($1,$2,true,false)', [shop, owner])
  assert.deepEqual((await q('select is_active,seller_onboarding_pending from shops where id=$1',[shop]))[0],
    { is_active: false, seller_onboarding_pending: true })
  await assert.rejects(q('update shops set seller_onboarding_pending=false,is_active=true where id=$1',[shop]), /onboarding_state_protected/)
  await assert.rejects(q('select seller_onboarding_publish($1)',[shop]), /seller_declaration_required/)
  await assert.rejects(q('insert into listings values ($1,$2,true)',[shop,shop]), /seller_onboarding_pending/)
  await db.exec('reset role')
  assert.equal((await q('select count(*)::int n from shops_public where id=$1',[shop]))[0].n,0)
  await q("insert into seller_profiles values ($1,'hobbyist',false,$2)",[shop,decl])
  await q("insert into seller_declarations values ($1,$2,$3,'hobbyist',false)",[shop,owner,decl])
  await q("update seller_profiles set seller_type='trader_company',declared_trader=true where shop_id=$1",[shop])
  await q("insert into seller_declarations values ($1,$2,$3,'trader_company',true)",[shop,owner,decl])
  await assert.rejects(q('select seller_onboarding_publish($1)',[shop]), /seller_declaration_required/)
  await q("insert into shop_private values ($1,'Example','Address','123','invalid')",[shop])
  await assert.rejects(q('select seller_onboarding_publish($1)',[shop]), /seller_declaration_required/)
  await q("update shop_private set contact_email='seller@example.test' where shop_id=$1",[shop])
  await q("update legal_declarations set active=false where id=$1",[decl])
  await assert.rejects(q('select seller_onboarding_publish($1)',[shop]), /seller_declaration_required/)
  await q("update legal_declarations set active=true where id=$1",[decl])
  await db.exec("set role authenticated; select set_config('test.uid','00000000-0000-0000-0000-000000000099',false)")
  await assert.rejects(q('select seller_onboarding_publish($1)',[shop]), /not_shop_owner/)
  await db.exec("select set_config('test.uid','" + owner + "',false)")
  await q('select seller_onboarding_publish($1)',[shop])
  await db.exec('reset role')
  assert.deepEqual((await q('select is_active,seller_onboarding_pending from shops where id=$1',[shop]))[0],
    { is_active: true, seller_onboarding_pending: false })
  assert.equal((await q('select is_active from shops where id=$1',['00000000-0000-0000-0000-000000000010']))[0].is_active,true)
  await assert.rejects(q("update legal_rules set enabled=false where key='seller_type_form'"), /disable_seller_requirement_first/)
})
