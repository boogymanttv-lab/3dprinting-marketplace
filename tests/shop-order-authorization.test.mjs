import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { PGlite } from '@electric-sql/pglite'
import ts from 'typescript'

const migration = name => readFileSync(new URL('../supabase/production/' + name, import.meta.url), 'utf8')
const denied = error => error.code === '42501'

test('shop entitlement guard preserves free signup, editing and server-managed plans', async t => {
  const db = new PGlite()
  t.after(() => db.close())
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create table public.shops(
      id integer primary key, owner_id integer not null, name text not null,
      plan_id text default 'free', plan_starts_at timestamptz, plan_expires_at timestamptz,
      billing_interval text, is_active boolean default true, total_sales integer default 0,
      stripe_customer_id text, stripe_subscription_id text, stripe_connect_account_id text,
      stripe_connect_onboarded boolean default false, stripe_connect_charges_enabled boolean default false,
      stripe_connect_payouts_enabled boolean default false
    );
    grant select,insert,update on public.shops to authenticated,service_role;
    alter table public.shops enable row level security;
    create policy fixture_shop_owner on public.shops for all to authenticated
      using (owner_id=1) with check (owner_id=1);
    create policy fixture_shop_admin on public.shops for all to service_role using (true) with check (true);
    set printingbg.supabase_project_ref='gyzjiwuaczfjrkztwjzm';
  `)
  await db.exec(migration('004c-08-protect-shop-entitlements.sql'))
  await db.exec("set role authenticated; insert into public.shops(id,owner_id,name,plan_id) values(1,1,'Free fixture','free'); update public.shops set name='Edited' where id=1")
  await assert.rejects(db.exec("insert into public.shops(id,owner_id,name,plan_id) values(2,1,'Fixture','pro')"),denied)
  await assert.rejects(db.exec("update public.shops set plan_id='pro' where id=1"),denied)
  await assert.rejects(db.exec("update public.shops set stripe_customer_id='fixture' where id=1"),denied)
  await assert.rejects(db.exec("update public.shops set total_sales=1 where id=1"),denied)
  await assert.rejects(db.exec(`insert into public.shops(id,owner_id,name) values(1,1,'Free fixture')
    on conflict (id) do update set plan_id='pro'`),denied)
  await assert.rejects(db.exec("update public.shops set owner_id=2 where id=1"),denied)
  await db.exec("reset role; set role service_role; update public.shops set plan_id='pro', total_sales=1 where id=1; reset role")
  const { rows:[shop] } = await db.query('select name,plan_id,total_sales from public.shops')
  assert.deepEqual(shop,{ name:'Edited',plan_id:'pro',total_sales:1 })
})

test('order state guard preserves new offline orders and trusted server status changes', async t => {
  const db = new PGlite()
  t.after(() => db.close())
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create table public.orders(
      id integer primary key, buyer_id integer not null, status text default 'new',
      payment_method text not null, total_amount numeric not null, completed_at timestamptz,
      tracking_number text, stripe_payment_intent_id text, platform_fee numeric, seller_amount numeric
    );
    grant select,insert,update on public.orders to authenticated,service_role;
    alter table public.orders enable row level security;
    create policy fixture_order_client on public.orders for all to authenticated using (buyer_id=1) with check (buyer_id=1);
    create policy fixture_order_server on public.orders for all to service_role using (true) with check (true);
    set printingbg.supabase_project_ref='gyzjiwuaczfjrkztwjzm';
  `)
  await db.exec(migration('004c-09-protect-order-state.sql'))
  await db.exec("set role authenticated; insert into public.orders(id,buyer_id,payment_method,total_amount) values (1,1,'cod',25),(2,1,'in_person',25)")
  await assert.rejects(db.exec("insert into public.orders(id,buyer_id,status,payment_method,total_amount) values (3,1,'completed','cod',25)"),denied)
  await assert.rejects(db.exec("insert into public.orders(id,buyer_id,payment_method,total_amount) values (3,1,'card',25)"),denied)
  await assert.rejects(db.exec("update public.orders set status='completed' where id=1"),denied)
  await assert.rejects(db.exec("update public.orders set total_amount=1 where id=1"),denied)
  await assert.rejects(db.exec(`insert into public.orders(id,buyer_id,payment_method,total_amount) values (1,1,'cod',25)
    on conflict (id) do update set status='completed'`),denied)
  await assert.rejects(db.exec("update public.orders set buyer_id=2 where id=1"),denied)
  await db.exec("reset role; set role service_role; update public.orders set status='accepted' where id=1; reset role")
  const { rows:[order] } = await db.query('select status from public.orders where id=1')
  assert.equal(order.status,'accepted')
})

test('seller status route checks ownership and status transitions before using service_role', async () => {
  const source = readFileSync(new URL('../src/app/api/orders/[id]/status/route.ts',import.meta.url), 'utf8')
  const script = ts.transpileModule(source,{ compilerOptions:{ module:ts.ModuleKind.CommonJS } }).outputText
  let user='seller'
  const changes=[]
  const table = {
    select() { return this }, eq() { return this },
    async maybeSingle() { return { data:{ id:'order', status:'new', shop_id:'shop', shop:{ name:'Shop' } } } },
  }
  // owner_id is not readable by browser roles: the route resolves it through the admin client (shops), never from the buyer-visible order row
  const owners = { select() { return this }, eq() { return this }, async maybeSingle() { return { data:{ owner_id:'seller' } } } }
  const writer = {
    update(value) { changes.push(value); return this }, eq() { return this }, select() { return this },
    async maybeSingle() { return { data:{ id:'order' } } },
  }
  const modules = {
    '@/lib/supabase/server':{ createClient:()=>({ auth:{ getUser:()=>({data:{user:{id:user}}}) }, from:()=>table }) },
    '@/lib/supabase/admin':{ createAdminClient:()=>({ from:name=>name==='shops'?owners:writer }) },
    '@/lib/email':{}, '@/types':{},
    'next/server':{ NextResponse:{ json:(_,response)=>response,redirect:(_,response)=>response } },
  }
  const exports={}
  runInNewContext(script,{ exports, require:name=>modules[name], process:{ env:{ STRIPE_MODE:'sandbox' } } })
  const post=status=>exports.POST({
    formData:async ()=>({get:key=>key==='status'?status:null}),
    headers:new Headers(),
  },{ params:{id:'order'} })
  assert.equal((await post('completed')).status,400)
  user='other'
  assert.equal((await post('accepted')).status,403)
  assert.equal(changes.length,0)
  user='seller'
  assert.equal((await post('accepted')).status,303)
  assert.equal(changes[0].status,'accepted')
})
