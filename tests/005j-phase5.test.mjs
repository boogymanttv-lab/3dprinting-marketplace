import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import ts from 'typescript'
import { PGlite } from '@electric-sql/pglite'

// Mission 005J Phase 5: GDPR. Export, guarded erasure, request register, incidents, retention, marketing token, access boundaries.
const require = createRequire(import.meta.url)
const src = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8')
const priv = (() => { const out = {}; new Function('exports', 'require', ts.transpileModule(src('src/lib/foundation/privacy.ts'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText)(out, require); return out })()

const U = '00000000-0000-0000-0000-0000000000a1', V = '00000000-0000-0000-0000-0000000000a2', STAFF = '00000000-0000-0000-0000-0000000000f1'
const SHOP = '00000000-0000-0000-0000-0000000000b1', LST = '00000000-0000-0000-0000-0000000000c1', O1 = '00000000-0000-0000-0000-0000000000d1', O2 = '00000000-0000-0000-0000-0000000000d2'
async function boot() {
  const db = new PGlite()
  await db.exec(`create role anon; create role authenticated; create role service_role;
    create schema auth; create table auth.users(id uuid primary key); create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create function public.append_only() returns trigger language plpgsql as $$ begin raise exception 'append-only'; end $$;
    create table public.audit_log(id serial primary key, actor_id uuid, action text, entity_id text, metadata jsonb);
    create function public.audit_record(p_actor uuid, p_role text, p_action text, p_entity_type text, p_entity_id text, p_outcome text default 'ok', p_metadata jsonb default '{}') returns bigint language plpgsql as $$
      declare k text; begin for k in select jsonb_object_keys(coalesce(p_metadata,'{}')) loop if lower(k) ~ '(^|_)(email|phone|password|passwd|token|secret|iban|address|card|tin|name)($|_)|api_?key' then raise exception 'metadata key % is not allowed', k; end if; end loop;
      insert into public.audit_log(actor_id, action, entity_id, metadata) values (p_actor, p_action, p_entity_id, p_metadata); return 1; end $$;
    create table public.legal_rules(key text primary key, enabled boolean not null default false, config jsonb not null default '{}', description text not null);
    create table public.legal_mail_outbox(id uuid primary key default gen_random_uuid(), state text, sent_at timestamptz, created_at timestamptz default now());
    create table public.profiles(id uuid primary key, email text, full_name text, phone text, city text, avatar_url text, is_deactivated boolean default false, deactivated_at timestamptz, created_at timestamptz default now());
    create table public.addresses(id serial primary key, user_id uuid, label text, full_name text, phone text, street text, city text, postal_code text, country text);
    create table public.shops(id uuid primary key, owner_id uuid, name text, slug text, description text, logo_url text, banner_url text, city text, phone text, website text, company_name text, eik text, vat_number text, company_address text,
      is_active boolean default true, created_at timestamptz default now(), stripe_subscription_id text, stripe_live_subscription_id text, stripe_connect_account_id text);
    create table public.shop_private(shop_id uuid, legal_name text, legal_address text, tin text, contact_email text);
    create table public.listings(id uuid primary key, shop_id uuid, title text, description text, price numeric, currency text, city text, is_active boolean default true, hidden_reason text, hidden_at timestamptz, created_at timestamptz default now());
    create table public.orders(id uuid primary key, buyer_id uuid, shop_id uuid, listing_title text, quantity int, total_amount numeric, payment_method text, shipping_address text, buyer_phone text, notes text, status text, created_at timestamptz default now(), updated_at timestamptz default now(), completed_at timestamptz);
    create table public.messages(id serial primary key, conversation_id uuid, sender_id uuid, content text, created_at timestamptz default now());
    create table public.conversations(id uuid primary key default gen_random_uuid(), buyer_id uuid, last_message text);
    create table public.reviews(id serial primary key, listing_id uuid, reviewer_id uuid, rating int, comment text, created_at timestamptz default now());
    create table public.requests(id serial primary key, buyer_id uuid, title text, description text, city text, budget_min numeric, budget_max numeric, created_at timestamptz default now());
    create table public.favorites(user_id uuid, listing_id uuid);
    create table public.consent_records(id bigserial primary key, subject_id uuid, purpose text, decision text, text_version text, source text, created_at timestamptz default now());
    create table public.plan_notifications(id serial primary key, user_id uuid, read_at timestamptz);
    create table public.order_notifications(order_id uuid, recipient_id uuid, read_at timestamptz);
    create table public.billing_subscriptions(user_id uuid, status text, ended_at timestamptz);
    create table public.commission_entries(id serial primary key, shop_id uuid, amount_cents int, document_id uuid);
    create table public.billing_documents(id uuid primary key default gen_random_uuid(), shop_id uuid, number text, recipient_snapshot jsonb);
    create table public.commission_charges(charge_id text, shop_id uuid, reconcile_needed boolean default false);
    create table public.safety_reports(id serial primary key, listing_id uuid, status text);
    create table public.seller_complaints(id serial primary key, shop_id uuid, status text);
    grant select, insert, update, delete on all tables in schema public to service_role; grant usage, select on all sequences in schema public to service_role;
    grant select on public.profiles to authenticated;
    insert into auth.users values ('${U}'), ('${V}');
    insert into profiles values ('${U}', 'u@example.test', 'Иван Иванов', '0888', 'София', 'a.png'), ('${V}', 'v@example.test', 'Друг Потребител', '0777', 'Варна', null);
    insert into addresses(user_id, label, full_name, phone, street, city, postal_code, country) values ('${U}', 'дом', 'Иван', '0888', 'ул. 1', 'София', '1000', 'BG');
    insert into shops(id, owner_id, name, slug, phone, company_name, eik) values ('${SHOP}', '${U}', 'Моят магазин', 'moy', '0888', 'ЕООД', '123');
    insert into shop_private values ('${SHOP}', 'Иван Иванов', 'адрес', '999', 'u@example.test');
    insert into listings(id, shop_id, title, price) values ('${LST}', '${SHOP}', 'Обява', 10);
    insert into orders(id, buyer_id, shop_id, listing_title, quantity, total_amount, status, shipping_address, buyer_phone, notes) values
      ('${O1}', '${V}', '${SHOP}', 'Обява', 1, 10, 'completed', 'ул. Купувач 5', '0777', 'бележка'),
      ('${O2}', '${U}', '${SHOP}', 'Моя покупка', 1, 5, 'completed', 'ул. 1', '0888', 'моя бележка');
    insert into messages(conversation_id, sender_id, content) values (gen_random_uuid(), '${U}', 'здравей'), (gen_random_uuid(), '${V}', 'чужд текст');
    insert into commission_entries(shop_id, amount_cents, document_id) values ('${SHOP}', 100, gen_random_uuid());
    insert into billing_documents(shop_id, number, recipient_snapshot) values ('${SHOP}', 'INV-1', '{"name":"Иван"}');`)
  await db.exec(readFileSync(new URL('../supabase/production/005j-06-privacy.sql', import.meta.url), 'utf8'))
  await db.exec(readFileSync(new URL('../supabase/production/005j-06-privacy.sql', import.meta.url), 'utf8'))
  return db
}
const q = async (db, sql, p) => (await db.query(sql, p)).rows

test('rules and retention policies install OFF; periods are unset placeholders and re-applying changes nothing', async () => {
  const db = await boot()
  const r = await q(db, `select key, enabled from legal_rules where key in ('privacy_requests','data_retention','marketing_consent')`)
  assert.equal(r.length, 3); assert.ok(r.every(x => x.enabled === false))
  const p = await q(db, `select * from retention_policies`); assert.ok(p.length >= 5 && p.every(x => x.enabled === false && x.days === null))
  await assert.rejects(db.query(`update retention_policies set days = 5`), /check/)
})

test('G7 requests: idempotent while open, rate-limited, closing/extension need reasons, closed is final, audited without personal data', async () => {
  const db = await boot()
  const a = (await q(db, `select privacy_request_submit($1,'access','моля',30) id`, [U]))[0].id
  assert.equal((await q(db, `select privacy_request_submit($1,'access',null,30) id`, [U]))[0].id, a)
  await q(db, `select privacy_request_submit($1,'erasure',null,30)`, [U]); await q(db, `select privacy_request_submit($1,'objection',null,30)`, [U])
  await assert.rejects(q(db, `select privacy_request_submit($1,'restriction',null,30)`, [U]), /rate_limited/)
  await assert.rejects(q(db, `select privacy_request_update($1,'completed','кратко',false,0,$2,'operator')`, [a, STAFF]), /decision_required/)
  await assert.rejects(q(db, `select privacy_request_update($1,null,null,false,10,$2,'operator')`, [a, STAFF]), /decision_required/)
  await q(db, `select privacy_request_update($1,null,'Удължаване заради сложност',false,10,$2,'operator')`, [a, STAFF])
  await assert.rejects(q(db, `select privacy_request_update($1,null,'Втори опит за удължаване',false,10,$2,'operator')`, [a, STAFF]), /already_extended/)
  await q(db, `select privacy_request_update($1,'completed','Данните са изпратени на заявителя',true,0,$2,'operator')`, [a, STAFF])
  await assert.rejects(q(db, `select privacy_request_update($1,'rejected','Опит за промяна след приключване',false,0,$2,'operator')`, [a, STAFF]), /request_closed/)
  const row = (await q(db, `select note, identity_verified_at, status from privacy_requests where id=$1`, [a]))[0]; assert.equal(row.note, null); assert.ok(row.identity_verified_at); assert.equal(row.status, 'completed')
  assert.ok((await q(db, `select count(*)::int c from audit_log where action like 'privacy.request%'`))[0].c >= 5)
})

test('G3 export contains only the person\'s own data; a seller sees no buyer contact data in the export; platform finance is excluded', async () => {
  const db = await boot()
  const e = (await q(db, `select privacy_export($1) x`, [U]))[0].x
  assert.equal(e.profile.email, 'u@example.test'); assert.equal(e.addresses.length, 1); assert.equal(e.shops[0].eik, '123'); assert.equal(e.messages_sent.length, 1)
  assert.equal(e.orders_as_buyer.length, 1); assert.equal(e.orders_as_seller.length, 2)
  const text = JSON.stringify(e)
  for (const foreign of ['ул. Купувач 5', '0777', 'чужд текст', 'v@example.test', '"бележка"']) assert.ok(!text.includes(foreign), foreign)
  assert.ok(!('commission_entries' in e) && !('billing_documents' in e))
})

test('G4 erasure: blockers stop it; needs verified request, typed confirmation; keeps orders/finance/consents; anonymises; never repeats', async () => {
  const db = await boot()
  await db.exec(`insert into orders(id, buyer_id, shop_id, listing_title, status) values (gen_random_uuid(), '${U}', '${SHOP}', 'Отворена', 'new')`)
  const chk = (await q(db, `select privacy_erasure_check($1) c`, [U]))[0].c
  assert.equal(chk.can_erase, false); assert.ok(chk.blockers.some(b => b.code === 'open_orders_as_buyer') && chk.blockers.some(b => b.code === 'open_orders_as_seller'))
  const id = (await q(db, `select privacy_request_submit($1,'erasure',null,30) id`, [U]))[0].id
  const erase = c => q(db, `select privacy_erase($1,$2,$3,$4,'super_admin') r`, [U, id, c, STAFF])
  await assert.rejects(erase('ERASE:' + U.slice(0, 8)), /identity_not_verified/)
  await q(db, `select privacy_request_update($1,'in_progress',null,true,0,$2,'operator')`, [id, STAFF])
  await assert.rejects(erase('nope'), /confirmation_required/)
  await assert.rejects(erase('ERASE:' + U.slice(0, 8)), /erasure_blocked/)
  assert.equal((await q(db, `select email from profiles where id=$1`, [U]))[0].email, 'u@example.test', 'blocked: nothing changed')
  // blockers cleared: draft invoice, subscription and uninvoiced commission also block
  await db.exec(`update orders set status='completed' where status='new'; update shops set stripe_subscription_id='sub_1'`)
  assert.ok((await q(db, `select privacy_erasure_check($1) c`, [U]))[0].c.blockers.some(b => b.code === 'active_subscription'))
  await db.exec(`update shops set stripe_subscription_id=null; insert into commission_entries(shop_id, amount_cents) values ('${SHOP}', 50)`)
  assert.ok((await q(db, `select privacy_erasure_check($1) c`, [U]))[0].c.blockers.some(b => b.code === 'uninvoiced_commission'))
  await db.exec(`update commission_entries set document_id = gen_random_uuid() where document_id is null`)
  await db.exec(`insert into consent_records(subject_id, purpose, decision, text_version, source) values ('${U}','marketing_email','granted','v1','account')`)
  const out = (await erase('ERASE:' + U.slice(0, 8)))[0].r
  assert.match(out.anonymised_email, /^erased-.*@deleted\.invalid$/)
  const p = (await q(db, `select * from profiles where id=$1`, [U]))[0]; assert.equal(p.full_name, 'Изтрит потребител'); assert.equal(p.phone, null); assert.equal(p.is_deactivated, true)
  assert.equal((await q(db, `select count(*)::int c from addresses where user_id=$1`, [U]))[0].c, 0); assert.equal((await q(db, `select count(*)::int c from shop_private`))[0].c, 0)
  const o = (await q(db, `select shipping_address, buyer_phone, notes, total_amount from orders where id=$1`, [O2]))[0]; assert.deepEqual([o.shipping_address, o.buyer_phone, o.notes, Number(o.total_amount)], [null, null, null, 5])
  assert.equal((await q(db, `select shipping_address from orders where id=$1`, [O1]))[0].shipping_address, 'ул. Купувач 5', 'another buyer\'s order data is not touched by this erasure')
  assert.equal((await q(db, `select content from messages where sender_id=$1`, [U]))[0].content, '[изтрито]'); assert.equal((await q(db, `select content from messages where sender_id=$1`, [V]))[0].content, 'чужд текст')
  assert.equal((await q(db, `select count(*)::int c from commission_entries`))[0].c, 2, 'ledger kept'); assert.equal((await q(db, `select number from billing_documents`))[0].number, 'INV-1', 'invoice register kept')
  assert.equal((await q(db, `select count(*)::int c from consent_records where subject_id=$1`, [U]))[0].c, 1, 'consent evidence kept')
  assert.equal((await q(db, `select is_active, name from shops`))[0].is_active, false); assert.equal((await q(db, `select is_active from listings`))[0].is_active, false)
  assert.equal((await q(db, `select status from privacy_requests where id=$1`, [id]))[0].status, 'completed')
  await assert.rejects(erase('ERASE:' + U.slice(0, 8)), /request_closed/)
  await assert.rejects(q(db, `select privacy_erase($1,$2,$3,$4,'super_admin')`, [V, (await q(db, `select privacy_request_submit($1,'access',null,30) id`, [V]))[0].id, 'ERASE:' + V.slice(0, 8), STAFF]), /not_found/, 'only an erasure request of that very person')
})

test('G8 incidents: deadline from configuration, closing needs measures, closed is final, event log is append-only', async () => {
  const db = await boot()
  const id = (await q(db, `select incident_open('Тестов инцидент','Описание без лични данни',array['profile'],10,'medium',null,72,$1,'super_admin') id`, [STAFF]))[0].id
  const h = (await q(db, `select extract(epoch from (authority_deadline - detected_at))/3600 h from security_incidents`))[0].h; assert.equal(Math.round(h), 72)
  await assert.rejects(q(db, `select incident_update($1,'closed',null,null,false,false,null,$2,'super_admin')`, [id, STAFF]), /measures_required/)
  await q(db, `select incident_update($1,null,null,null,true,false,'Известен КЗЛД',$2,'super_admin')`, [id, STAFF])
  assert.ok((await q(db, `select authority_notified_at from security_incidents`))[0].authority_notified_at)
  await q(db, `select incident_update($1,'closed','low','Сменени ключове и ограничен достъп',false,false,null,$2,'super_admin')`, [id, STAFF])
  await assert.rejects(q(db, `select incident_update($1,'open',null,null,false,false,null,$2,'super_admin')`, [id, STAFF]), /incident_closed/)
  await assert.rejects(db.query(`update security_incident_events set note='x'`), /append-only/)
})

test('G5 retention: rule off => nothing; dry run counts without deleting; apply touches only eligible rows; order buyer contact only in finished orders', async () => {
  const db = await boot()
  assert.equal((await q(db, `select retention_run(false,null,'system') r`))[0].r.skipped, 'rule_off')
  await db.exec(`update legal_rules set enabled=true where key='data_retention';
    insert into legal_mail_outbox(state, sent_at, created_at) values ('sent', now()-interval '200 days', now()-interval '200 days'), ('sent', now()-interval '5 days', now()-interval '5 days'), ('pending', null, now()-interval '200 days');
    update orders set completed_at = now()-interval '200 days', updated_at = now()-interval '200 days' where id='${O1}';
    insert into orders(id, buyer_id, shop_id, status, shipping_address, buyer_phone, updated_at) values ('00000000-0000-0000-0000-0000000000d3','${V}','${SHOP}','new','ул. активна','0999', now()-interval '200 days');
    update retention_policies set days=90, enabled=true where key in ('legal_mail_outbox','order_buyer_contact')`)
  const dry = (await q(db, `select retention_run(false,null,'system') r`))[0].r
  assert.deepEqual([dry.applied, dry.counts.legal_mail_outbox, dry.counts.order_buyer_contact], [false, 1, 1]); assert.equal((await q(db, `select count(*)::int c from legal_mail_outbox`))[0].c, 3)
  await q(db, `select retention_run(true,$1,'super_admin')`, [STAFF])
  assert.equal((await q(db, `select count(*)::int c from legal_mail_outbox`))[0].c, 2, 'old sent mail removed, recent and pending kept')
  assert.equal((await q(db, `select shipping_address from orders where id=$1`, [O1]))[0].shipping_address, null)
  assert.equal((await q(db, `select shipping_address from orders where id='00000000-0000-0000-0000-0000000000d3'`))[0].shipping_address, 'ул. активна', 'open order untouched')
  assert.equal(Number((await q(db, `select total_amount from orders where id=$1`, [O1]))[0].total_amount), 10, 'financial amounts untouched')
})

test('G2 marketing: default is no; only an explicit current grant counts; the unsubscribe token is signed, tamper-proof and absent without a secret', async () => {
  const db = await boot()
  const opted = async () => (await q(db, `select marketing_opted_in($1) o`, [U]))[0].o
  assert.equal(await opted(), false)
  await db.exec(`insert into consent_records(subject_id, purpose, decision, text_version, source) values ('${U}','marketing_email','granted','v1','account')`); assert.equal(await opted(), true)
  await db.exec(`insert into consent_records(subject_id, purpose, decision, text_version, source) values ('${U}','marketing_email','withdrawn','v1','settings')`); assert.equal(await opted(), false)
  delete process.env.PRINTINGBG_UNSUBSCRIBE_SECRET; assert.equal(priv.unsubscribeToken(U), null); assert.equal(priv.unsubscribeUrl('https://x.test', U), null)
  process.env.PRINTINGBG_UNSUBSCRIBE_SECRET = 'x'.repeat(40)
  const t = priv.unsubscribeToken(U); assert.equal(priv.verifyUnsubscribeToken(t), U)
  assert.equal(priv.verifyUnsubscribeToken(t.replace(U, V)), null); assert.equal(priv.verifyUnsubscribeToken(t.slice(0, -2) + '00'), null); assert.equal(priv.verifyUnsubscribeToken(undefined), null)
  delete process.env.PRINTINGBG_UNSUBSCRIBE_SECRET
})

test('browser roles cannot read or call any of it, apart from their own request rows', async () => {
  const db = await boot()
  const id = (await q(db, `select privacy_request_submit($1,'access',null,30) id`, [U]))[0].id; await q(db, `select privacy_request_submit($1,'access',null,30)`, [V])
  await db.exec(`grant select on public.privacy_requests to authenticated; alter table public.privacy_requests enable row level security; set role authenticated; set test.uid = '${U}'`)
  assert.deepEqual((await q(db, `select id from privacy_requests`)).map(r => r.id), [id], 'own request only')
  await assert.rejects(db.query(`insert into privacy_requests(kind, due_at) values ('access', now())`), /permission denied/)
  for (const t of ['security_incidents', 'security_incident_events', 'retention_policies']) await assert.rejects(db.query(`select * from ${t}`), /permission denied/, t)
  for (const f of ['privacy_export($1)', 'privacy_erasure_check($1)', 'marketing_opted_in($1)']) await assert.rejects(db.query(`select ${f}`, [V]), /permission denied/, f)
  await db.exec('reset role')
})

test('routes: flows are behind their rule and role; erasure never hard-deletes the auth user; retention cron is double-gated and dry by default', () => {
  const r = f => src('src/app/api/' + f + '/route.ts')
  assert.match(r('account/privacy'), /userGate\('privacy_requests'\)/); assert.match(r('account/privacy/export'), /userGate\('privacy_requests'\)/)
  assert.match(r('admin/privacy/[id]'), /staffGate\('privacy_requests', 'operator'\)/); assert.match(r('admin/privacy/[id]/erase'), /staffGate\('privacy_requests', 'super_admin'\)/); assert.match(r('admin/privacy/[id]/export'), /super_admin/)
  for (const f of ['admin/privacy/[id]/erase', 'account/privacy', 'admin/retention', 'cron/retention']) assert.ok(!/deleteUser|\.delete\(\)/.test(r(f)), f)
  assert.match(r('admin/privacy/[id]/erase'), /ban_duration/); assert.match(r('admin/incidents'), /adminGate\('super_admin'\)/); assert.match(r('admin/retention'), /adminGate\('super_admin'\)/)
  const cron = r('cron/retention'); assert.match(cron, /PRINTINGBG_RETENTION_CLEANUP/); assert.match(cron, /auto_apply === true/)
  assert.match(r('admin/email'), /ruleEnabled\('marketing_consent'\)/); assert.match(r('admin/email'), /marketing_opted_in/)
  assert.match(r('account/delete'), /ruleEnabled\('privacy_requests'\)/); assert.match(r('account/delete'), /deleteUser/, 'the old flow stays while the rule is off')
  assert.match(src('src/app/admin/users/page.tsx'), /admin\.read\.users_list/)
  assert.ok(existsSync(new URL('../src/app/api/marketing/unsubscribe/route.ts', import.meta.url))); assert.ok(!/unsubscribe/.test(src('src/lib/foundation/rules.ts')), 'unsubscribing is never behind a rule')
})
