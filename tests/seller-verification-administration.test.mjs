import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'

test('seller verification administration preserves explicit approval and owner boundaries', async t => {
  const db = new PGlite()
  t.after(() => db.close())
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid',true),'')::uuid $$;
    create table profiles(id uuid primary key, role text, is_deactivated boolean default false);
    create table shops(id uuid primary key, owner_id uuid);
    create table legal_rules(key text primary key, enabled boolean default false, config jsonb default '{}', updated_at timestamptz, updated_by uuid);
    create table legal_declarations(id uuid primary key default gen_random_uuid(), kind text, version integer, locale text, body text,
      active boolean default false, effective_from timestamptz, unique(kind,version,locale));
    create table seller_profiles(shop_id uuid primary key, seller_type text default 'unset', verification_status text default 'unconfirmed',
      declared_trader boolean, declaration_id uuid, declared_at timestamptz, updated_at timestamptz);
    create table seller_declarations(id uuid primary key default gen_random_uuid(), shop_id uuid, user_id uuid, declaration_id uuid,
      seller_type text, declared_trader boolean, created_at timestamptz default now());
    create table shop_private(shop_id uuid, legal_name text, legal_address text, tin text, contact_email text);
    create table audit_log(action text);
    create function audit_record(uuid,text,text,text,text,text,jsonb) returns bigint language plpgsql as $$
      begin insert into audit_log values ($3); return 1; end $$;
    insert into profiles values ('00000000-0000-0000-0000-000000000001','super_admin',false);
    insert into shops values ('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000003');
    insert into seller_profiles(shop_id) values ('00000000-0000-0000-0000-000000000002');
    insert into legal_rules(key) values ('seller_type_form'),('seller_confirmation');
  `)
  await db.exec(readFileSync(new URL('../supabase/production/005p-01-seller-verification-administration.sql', import.meta.url), 'utf8'))
  const q = async (sql, args) => (await db.query(sql, args)).rows
  const admin = '00000000-0000-0000-0000-000000000001', shop = '00000000-0000-0000-0000-000000000002', owner = '00000000-0000-0000-0000-000000000003'
  const config = (actor, action, body, id, form = false, confirmation = false) =>
    q('select seller_verification_admin_config($1,$2,$3,$4,$5,$6) as result', [actor, action, body, id, form, confirmation])
  await assert.rejects(config(owner, 'draft', 'A sufficiently long declaration'), /forbidden/)
  await assert.rejects(config(admin, 'settings', null, null, true, true), /no_active_declaration/)
  const [{ result: draft }] = await config(admin, 'draft', 'A sufficiently long declaration')
  assert.equal((await q('select active from legal_declarations'))[0].active, false)
  await config(admin, 'publish', null, draft.id)
  await config(admin, 'settings', null, null, true, true)
  assert.equal((await q("select config->>'notice_basis' as basis from legal_rules where key='seller_confirmation'"))[0].basis, 'delivered')
  await db.exec("select set_config('test.uid','00000000-0000-0000-0000-000000000004',false)")
  await assert.rejects(q('select seller_declare($1,$2,$3,$4)', [shop, 'hobbyist', false, draft.id]), /not_shop_owner/)
  await db.exec("select set_config('test.uid','00000000-0000-0000-0000-000000000003',false)")
  await assert.rejects(q('select seller_declare($1,$2,$3,$4)', [shop, 'trader_company', true, draft.id]), /incomplete_private_details/)
  await q('select seller_declare($1,$2,$3,$4)', [shop, 'hobbyist', false, draft.id])
  await q('select seller_declare($1,$2,$3,$4)', [shop, 'hobbyist', false, draft.id])
  assert.equal((await q('select count(*)::int as n from seller_declarations'))[0].n, 1)
  assert.equal((await q('select verification_status from seller_profiles'))[0].verification_status, 'unconfirmed')
})
