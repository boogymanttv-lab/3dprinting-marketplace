import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { PGlite } from '@electric-sql/pglite'

test('synthetic archive opens in a separate offline PostgreSQL data directory', async t => {
  const source = new PGlite()
  t.after(() => source.close())
  await source.exec(`
    create role authenticated;
    create schema auth;
    create schema storage;
    create schema supabase_migrations;
    create table auth.users(id int primary key);
    create table public.shops(id int primary key, owner_id int references auth.users);
    create table public.listings(id int primary key, shop_id int references public.shops);
    create table storage.objects(id int primary key);
    create table supabase_migrations.schema_migrations(version text primary key);
    alter table public.shops enable row level security;
    create policy shop_policy on public.shops for select to authenticated using (false);
    create function public.fixture_trigger() returns trigger language plpgsql
      as $$ begin return new; end $$;
    create trigger fixture_trigger before insert on public.listings
      for each row execute function public.fixture_trigger();
    insert into auth.users values (1);
    insert into public.shops values (1,1);
    insert into public.listings values (1,1);
    insert into storage.objects values (1);
    insert into supabase_migrations.schema_migrations values ('004c-fixture');
  `)
  const archive = await source.dumpDataDir('gzip')
  const bytes = Buffer.from(await archive.arrayBuffer())
  assert.ok(bytes.length > 0)
  const sha256 = value => createHash('sha256').update(value).digest('hex')
  const restoredArchive = new Blob([Buffer.from(bytes)])
  assert.equal(sha256(Buffer.from(await restoredArchive.arrayBuffer())), sha256(bytes))
  const restored = await PGlite.create({ loadDataDir: restoredArchive })
  t.after(() => restored.close())
  const { rows } = await restored.query(`select
    (select count(*)::int from auth.users) as users,
    (select count(*)::int from public.shops) as shops,
    (select count(*)::int from public.listings) as listings,
    (select count(*)::int from storage.objects) as objects,
    (select count(*)::int from supabase_migrations.schema_migrations) as migrations,
    (select count(*)::int from pg_policies where policyname='shop_policy') as policies,
    (select count(*)::int from pg_trigger where tgname='fixture_trigger') as triggers
  `)
  assert.deepEqual(rows[0], { users:1, shops:1, listings:1, objects:1, migrations:1, policies:1, triggers:1 })
  await restored.exec('delete from public.listings')
  assert.equal((await source.query('select count(*)::int as n from public.listings')).rows[0].n, 1)
})
