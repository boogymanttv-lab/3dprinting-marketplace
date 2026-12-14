import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'

const migration = name =>
  readFileSync(new URL('../supabase/production/' + name, import.meta.url), 'utf8')

test('standalone sales ACL leaves direct execution exclusively to the server role', async t => {
  const db = new PGlite()
  t.after(() => db.close())
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create table public.sales_fixture (total numeric not null);
    insert into public.sales_fixture values(0);
    create function public.increment_shop_sales(p_shop_id uuid,p_amount numeric) returns void
      language sql security definer set search_path=pg_catalog,pg_temp as
      $$ update public.sales_fixture set total=total+p_amount $$;
    set printingbg.supabase_project_ref='gyzjiwuaczfjrkztwjzm';
  `)
  await db.exec(migration('004c-06-restrict-shop-sales-rpc.sql'))
  const { rows:[grants] } = await db.query(`select
    has_function_privilege('anon',oid,'execute') as anon,
    has_function_privilege('authenticated',oid,'execute') as authenticated,
    has_function_privilege('service_role',oid,'execute') as service_role
    from pg_proc where oid = 'public.increment_shop_sales(uuid,numeric)'::regprocedure`)
  assert.deepEqual(grants, { anon:false, authenticated:false, service_role:true })
  await db.exec("set role service_role; select public.increment_shop_sales(gen_random_uuid(),4); reset role")
  assert.equal((await db.query('select total::int as total from public.sales_fixture')).rows[0].total,4)
})

test('profile role guard keeps normal profile editing and administrator role assignment', async t => {
  const db = new PGlite()
  t.after(() => db.close())
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create table public.profiles(id integer primary key, role text not null, full_name text not null);
    insert into public.profiles values(1,'user','Fixture');
    grant select,update on public.profiles to authenticated,service_role;
    alter table public.profiles enable row level security;
    create policy fixture_select on public.profiles for select using (true);
    create policy fixture_update on public.profiles for update using (id=1);
    set printingbg.supabase_project_ref='gyzjiwuaczfjrkztwjzm';
  `)
  await db.exec(migration('004c-07-protect-profile-role.sql'))
  await db.exec("set role authenticated; update public.profiles set full_name='Edited',role='user' where id=1")
  await assert.rejects(db.exec("update public.profiles set role='super_admin' where id=1"), error => error.code === '42501')
  await db.exec("reset role; set role service_role; update public.profiles set role='operator' where id=1; reset role")
  const { rows:[profile] } = await db.query('select role, full_name from public.profiles where id=1')
  assert.deepEqual(profile,{ role:'operator', full_name:'Edited' })
})
