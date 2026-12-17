import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'

// D49: owner-approved business decisions: keep-oldest default (O4), 30-day notice (B4), complaints through orders (O1/O2). Local only; nothing is enabled.
const F = n => readFileSync(new URL('../supabase/production/' + n, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const SQL = F('005k-01-d49-business-decisions.sql'), RB = F('005k-01-rollback.sql')
const SHOP = '00000000-0000-0000-0000-0000000000a1', OWNER = '00000000-0000-0000-0000-0000000000b1', BUYER = '00000000-0000-0000-0000-0000000000c1', OTHER = '00000000-0000-0000-0000-0000000000c2', ORDER = '00000000-0000-0000-0000-0000000000e1'
const q = async (db, s, p) => (await db.query(s, p)).rows

test('O4: the four limit functions differ from their original definitions ONLY by the ordering (oldest first), rollback restores newest first', () => {
  const orig = new Map()
  for (const f of ['005g-02-listing-states-and-limits.sql', '005h-01-subscription-lifecycle.sql']) for (const p of F(f).split(/(?=create or replace function )/).slice(1)) { const m = /^create or replace function public\.(\w+)/.exec(p); orig.set(m[1], p.slice(0, p.search(/\$\$;/) + 3)) }
  for (const n of ['plan_transition_preview', 'plan_transition_apply', 'plan_transition_reactivate', 'billing_enforce_shop_limit']) {
    const nw = SQL.split(/(?=create or replace function )/).find(p => p.startsWith('create or replace function public.' + n + '(')); const body = nw.slice(0, nw.search(/\$\$;/) + 3)
    assert.equal(body.replace('l.created_at asc, l.id asc', 'l.created_at desc, l.id desc'), orig.get(n), n + ' is unchanged apart from the ordering')
    assert.ok(!body.includes('created_at desc, l.id desc'), n + ' no longer keeps the newest')
    const back = RB.split(/(?=create or replace function )/).find(p => p.startsWith('create or replace function public.' + n + '(')); assert.equal(back.slice(0, back.search(/\$\$;/) + 3), orig.get(n), n + ' rollback = original')
  }
  assert.ok(SQL.includes('(c.listing_id is null)'), "the producer's own choice still comes first")
})

async function boot() {
  const db = new PGlite()
  await db.exec(`create role anon; create role authenticated; create role service_role;
    create schema auth; create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create table public.shops(id uuid primary key, owner_id uuid);
    create table public.orders(id uuid primary key, buyer_id uuid, shop_id uuid, status text);
    create table public.legal_rules(key text primary key, enabled boolean not null default false, config jsonb not null default '{}', description text not null, updated_at timestamptz default now(), updated_by uuid);
    insert into legal_rules(key, description, config) values ('terms_notice', 'x', '{"min_notice_days": 15}');
    create table public.audit_log(id serial primary key, action text, entity_id text);
    create function public.audit_record(p_actor uuid, p_role text, p_action text, p_entity_type text, p_entity_id text, p_outcome text default 'ok', p_metadata jsonb default '{}') returns bigint language plpgsql as $$ begin insert into public.audit_log(action, entity_id) values (p_action, p_entity_id); return 1; end $$;
    create function public.is_shop_owner(p_shop uuid) returns boolean language sql stable security definer as $$ select exists (select 1 from public.shops s where s.id = p_shop and s.owner_id = auth.uid()) $$;
    create function public.plan_transition_apply(uuid) returns integer language sql as $$ select 0 $$;
    insert into shops values ('${SHOP}','${OWNER}'); insert into orders values ('${ORDER}','${BUYER}','${SHOP}','new');`)
  // the four functions need tables that this mini schema does not have: install only the complaints/config part for the behaviour test
  const part = SQL.slice(SQL.indexOf('-- ===== B3 / B4'))
  await db.exec(part.replace(/^commit;\s*$/m, '')); await db.exec(part.replace(/^commit;\s*$/m, ''))
  return db
}

test('B3/B4/O1/O2 config: 30-day notice, 30-day confirmation window, 48 h / 72 h; every rule stays disabled; migration is repeatable', async () => {
  const db = await boot()
  const r = await q(db, `select key, enabled, config from legal_rules order by key`)
  assert.ok(r.every(x => x.enabled === false))
  assert.equal(r.find(x => x.key === 'terms_notice').config.min_notice_days, 30)
  assert.equal(r.find(x => x.key === 'seller_confirmation').config.window_days, 30)
  const oc = r.find(x => x.key === 'order_complaints').config; assert.equal(oc.reminder_hours, 48); assert.equal(oc.escalation_hours, 72)
})

test('O1/O2: complaint belongs to the buyer of the order, one open per order, reminder at 48 h, escalation at 72 h, seller answer stops the clock, access is scoped', async () => {
  const db = await boot()
  await assert.rejects(q(db, `select public.order_complaint_submit($1,$2,'defect','Артикулът е с дефект')`, [ORDER, OTHER]), /not_found/)
  await assert.rejects(q(db, `select public.order_complaint_submit($1,$2,'defect','кратко')`, [ORDER, BUYER]), /./)
  const [{ order_complaint_submit: id }] = await q(db, `select public.order_complaint_submit($1,$2,'defect','Артикулът е с дефект')`, [ORDER, BUYER])
  await assert.rejects(q(db, `select public.order_complaint_submit($1,$2,'other','Втора рекламация за същото')`, [ORDER, BUYER]), /already_open/)
  const c = (await q(db, `select extract(epoch from remind_at - created_at)/3600 rh, extract(epoch from escalate_at - created_at)/3600 eh, status from order_complaints`))[0]
  assert.ok(Math.abs(c.rh - 48) < 0.01 && Math.abs(c.eh - 72) < 0.01 && c.status === 'open')
  const sweep = async h => (await q(db, `select public.order_complaints_sweep(now() + make_interval(hours => $1)) r`, [h]))[0].r
  assert.deepEqual(await sweep(47), { reminded: 0, escalated: 0 })
  assert.deepEqual(await sweep(49), { reminded: 1, escalated: 0 }); assert.deepEqual(await sweep(50), { reminded: 0, escalated: 0 }, 'reminded once')
  assert.deepEqual(await sweep(73), { reminded: 0, escalated: 1 }); assert.deepEqual(await sweep(80), { reminded: 0, escalated: 0 }, 'escalated once')
  assert.equal((await q(db, `select count(*)::int n from audit_log where action='order_complaint.escalate'`))[0].n, 1)
  assert.equal((await q(db, `select public.order_complaint_respond($1,$2,'Ще изпратим заместител') r`, [id, OTHER]))[0].r, false, 'only the shop owner answers')
  assert.equal((await q(db, `select public.order_complaint_respond($1,$2,'Ще изпратим заместител') r`, [id, OWNER]))[0].r, true)
  assert.equal((await q(db, `select status from order_complaints`))[0].status, 'answered')
  assert.equal((await q(db, `select order_complaint_submit($1,$2,'other','Нова рекламация след отговор') i`, [ORDER, BUYER])).length, 1, 'a new complaint is possible once the first is answered')
  // access: buyer and shop owner read, others do not; nobody writes directly or calls the functions
  await db.exec(`grant usage on schema auth to authenticated, anon; grant usage on schema public to authenticated, anon, service_role; grant select on public.shops to authenticated`)
  for (const [uid, n] of [[BUYER, 2], [OWNER, 2], [OTHER, 0]]) { await db.exec(`set role authenticated; set test.uid = '${uid}'`); assert.equal((await q(db, `select count(*)::int n from order_complaints`))[0].n, n, uid); await db.exec('reset role') }
  await db.exec(`set role authenticated; set test.uid = '${BUYER}'`)
  await assert.rejects(db.query(`update order_complaints set status='closed'`), /permission denied/)
  await assert.rejects(db.query(`select public.order_complaints_sweep()`), /permission denied/)
  await assert.rejects(db.query(`select public.order_complaint_submit('${ORDER}','${BUYER}','other','Опит от браузъра')`), /permission denied/)
})
