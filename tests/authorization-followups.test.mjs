import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { PGlite } from '@electric-sql/pglite'

const source = path => new URL('../supabase/' + path, import.meta.url)
const baseline = ['001_initial','002_terms_consent','003_stripe_billing','004_admin_and_lifecycle',
  '005_stripe_connect','007_requests','009_request_quantity','011_order_phone','012_order_items',
  '013_plan_starts_at','015_credits_and_promotions'].map(name => source('migrations/' + name + '.sql'))
const guard = error => error.code === '42501'
const load = name => readFileSync(source('production/' + name + '.sql'), 'utf8')

test('authorization follow-ups on the existing marketplace baseline', {
  skip: baseline.every(existsSync) ? false : 'requires the project’s private baseline migrations',
}, async t => {
  const db = new PGlite()
  t.after(() => db.close())
  const one = async (q,args) => (await db.query(q,args)).rows[0]
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; grant usage on schema auth to authenticated;
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
    $$;
    create table auth.users(id uuid primary key default gen_random_uuid(),email text, raw_user_meta_data jsonb);
    create function uuid_generate_v4() returns uuid language sql as $$select gen_random_uuid()$$;`)
  for (const migration of baseline) await db.exec(readFileSync(migration,'utf8').replace(/^create extension .*$/gmi,''))
  await db.exec(`
    grant select,insert,update on all tables in schema public to authenticated,service_role;
    create schema storage; grant usage on schema storage to authenticated;
    create table storage.objects(bucket_id text,name text, primary key(bucket_id,name));
    create function storage.foldername(name text) returns text[] language sql immutable as $$
      select (string_to_array(name,'/'))[1:cardinality(string_to_array(name,'/'))-1]
    $$;
    grant select,insert,update,delete on storage.objects to authenticated;
    alter table storage.objects enable row level security;
    create policy "Authenticated users can upload listing images" on storage.objects for insert to authenticated
      with check (bucket_id='listing-images');
    create policy "Users can delete own listing images" on storage.objects for delete to authenticated
      using (bucket_id='listing-images');
    create policy "Shop owners can upload images" on storage.objects for insert to authenticated
      with check (bucket_id='shop-images' and auth.uid()::text=(storage.foldername(name))[1]);
    create policy "Public read fixture images" on storage.objects for select using (true);
    set printingbg.supabase_project_ref='gyzjiwuaczfjrkztwjzm';`)
  for (const file of ['05-restrict-request-offer-acceptance','07-protect-profile-role','08-protect-shop-entitlements',
    '09-protect-order-state','10-protect-account-lifecycle','11-protect-request-offer-state',
    '12-scope-marketplace-image-writes','13-authoritative-offline-order','14-close-direct-offline-order-writes',
    '15-add-own-profile-reader','16-limit-public-profile-fields','17-protect-listing-entitlements']) {
    await db.exec(load('004c-' + file))
  }
  const signup = async name => (await one("insert into auth.users(email,raw_user_meta_data) values($1,$2) returning id",
    [name+'@fixture.invalid',{full_name:name,role:'super_admin'}])).id
  const buyer=await signup('Buyer'),seller=await signup('Seller'),admin=await signup('Admin')
  const asUser = async who => {
    await db.exec('reset role; set role authenticated')
    await one("select set_config('request.jwt.claim.sub',$1,false)",[who])
  }
  const asServer = () => db.exec('reset role; set role service_role')

  await t.test('registration applies ordinary rights, own profile edits work and administrator lifecycle is separate', async () => {
    assert.deepEqual(await one('select role,is_deactivated from profiles where id=$1',[buyer]),{role:'user',is_deactivated:false})
    await asUser(buyer)
    assert.equal((await one('select role from read_own_profile_settings()')).role,'user')
    assert.ok(await one('select full_name from profiles where id=$1',[seller]))
    await assert.rejects(one('select email from profiles where id=$1',[seller]),guard)
    await assert.rejects(one('select phone from profiles where id=$1',[seller]),guard)
    await one("update profiles set full_name='Edited' where id=$1",[buyer])
    await assert.rejects(one("update profiles set is_deactivated=true where id=$1",[buyer]),guard)
    await assert.rejects(one("update profiles set email='new@fixture.invalid' where id=$1",[buyer]),guard)
    await asServer()
    assert.ok((await one('select email from profiles where id=$1',[seller])).email)
    await one("update profiles set role='super_admin' where id=$1",[admin])
    const change=(actor,target,action)=>one('select change_account_lifecycle($1,$2,$3) as changed',[actor,target,action])
    assert.equal((await change(admin,buyer,'admin-toggle')).changed,true)
    await assert.rejects(change(buyer,buyer,'reactivate'),guard)
    assert.equal((await change(admin,buyer,'admin-toggle')).changed,false)
    assert.equal((await change(buyer,buyer,'deactivate')).changed,true)
    assert.equal((await change(buyer,buyer,'reactivate')).changed,true)
    await db.exec('reset role')
    assert.deepEqual(await one('select full_name,is_deactivated from profiles where id=$1',[buyer]),{full_name:'Edited',is_deactivated:false})
  })

  await asUser(seller)
  const {id:shop}=await one("insert into shops(owner_id,name,slug) values($1,'Fixture Shop','fixture-shop') returning id",[seller])
  await one("update shops set name='Edited shop' where id=$1",[shop])
  await assert.rejects(one("update shops set plan_id='pro' where id=$1",[shop]),guard)
  const {id:listing}=await one("insert into listings(shop_id,title,price,quantity,currency) values($1,'Part',25,4,'EUR') returning id",[shop])
  await assert.rejects(one("update listings set promo_rank=3 where id=$1",[listing]),guard)
  await assert.rejects(one("update listings set is_request_order=true where id=$1",[listing]),guard)
  await db.exec('reset role')

  await t.test('owned uploads, offer acceptance and request state use their intended paths', async () => {
    await asUser(buyer)
    await one("insert into storage.objects values('listing-images',$1)",['requests/'+buyer+'/own.png'])
    await assert.rejects(one("insert into storage.objects values('listing-images',$1)",['listings/'+shop+'/foreign.png']),guard)
    const {id:request}=await one("insert into requests(buyer_id,title,description) values($1,'Fixture request','Synthetic') returning id",[buyer])
    await assert.rejects(one("update requests set status='assigned' where id=$1",[request]),guard)
    await asUser(seller)
    await one("insert into storage.objects values('listing-images',$1)",['listings/'+shop+'/own.png'])
    const name=seller+'/banner.png'
    await one("insert into storage.objects values('shop-images',$1) on conflict (bucket_id,name) do update set name=excluded.name",[name])
    await one("insert into storage.objects values('shop-images',$1) on conflict (bucket_id,name) do update set name=excluded.name",[name])
    const {id:offer}=await one("insert into request_offers(request_id,shop_id,price) values($1,$2,50) returning id",[request,shop])
    await assert.rejects(one("update request_offers set status='accepted' where id=$1",[offer]),guard)
    await asUser(buyer)
    const chosen=await one('select accept_request_offer($1) as id',[offer])
    assert.match(chosen.id,/^[a-f0-9-]{36}$/)
    await db.exec('reset role')
    assert.equal((await one('select status from requests where id=$1',[request])).status,'assigned')
  })

  await t.test('COD and onsite order creation derive totals, serialize stock, and retain server status changes', async () => {
    const attempt=randomUUID(), hash='a'.repeat(64)
    function checkout(method,quantity,expectedPrice,attemptId=attempt,requestHash=hash) {
      return one('select * from place_verified_offline_order($1,$2,$3,$4)',[
        {buyer_id:buyer,shop_id:shop,listing_id:listing,total_amount:0.01,payment_method:method},
        JSON.stringify([{listing_id:listing,quantity,listing_price:expectedPrice}]),attemptId,requestHash,
      ])
    }
    await asUser(buyer)
    await assert.rejects(checkout('cod',1,25),guard)
    await assert.rejects(one("insert into orders (buyer_id,shop_id,listing_id,listing_title,listing_price,total_amount) values($1,$2,$3,'Part',25,25)",
      [buyer,shop,listing]),guard)
    await asServer()
    await assert.rejects(checkout('cod',1,0.01),error=>error.code==='P0001')
    await assert.rejects(checkout('cod',5,25),error=>error.code==='P0001')
    const cod=await checkout('cod',2,25)
    assert.equal(cod.created,true)
    assert.deepEqual(await checkout('cod',2,25),{order_id:cod.order_id,created:false})
    await assert.rejects(checkout('cod',2,25,attempt,'b'.repeat(64)),error=>error.code==='22023')
    assert.equal((await checkout('in_person',1,25,randomUUID())).created,true)
    let order=await one('select total_amount::int,quantity,status from orders where id=$1',[cod.order_id])
    assert.deepEqual(order,{total_amount:50,quantity:2,status:'new'})
    assert.equal((await one('select quantity from listings where id=$1',[listing])).quantity,1)
    await asUser(seller)
    await assert.rejects(one("update orders set status='completed' where id=$1",[cod.order_id]),guard)
    await asServer()
    await one("update orders set status='accepted' where id=$1",[cod.order_id])
    order=await one('select status from orders where id=$1',[cod.order_id])
    assert.equal(order.status,'accepted')
  })

  await t.test('credit RPCs retain server-only ledger and balance operations', async () => {
    await asUser(buyer)
    await assert.rejects(one("select add_credits($1,10,'bonus','fixture',null)",[buyer]),guard)
    await asServer()
    assert.equal((await one("select add_credits($1,10,'bonus','fixture',null) as ok",[buyer])).ok,true)
    assert.equal((await one("select spend_credits($1,3,'fixture',null) as ok",[buyer])).ok,true)
    assert.equal((await one('select balance from credit_balances where user_id=$1',[buyer])).balance,7)
  })
})
