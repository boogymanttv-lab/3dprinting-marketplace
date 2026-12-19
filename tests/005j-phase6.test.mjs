import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { createHash } from 'node:crypto'
import ts from 'typescript'
import { PGlite } from '@electric-sql/pglite'

// Mission 005J Phase 6 (U5/U6/U8): card eligibility, Stripe mirror, additive migration, controlled end of the Stripe link, marketing recipients.
const require = createRequire(import.meta.url)
const src = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8')
const load = (file, mods = {}) => { const out = {}; new Function('exports', 'require', ts.transpileModule(src(file), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText)(out, n => (n in mods ? mods[n] : require(n))); return out }
const { cardEligibility } = load('src/lib/foundation/card-eligibility.ts', { './rules': { ruleEnabled: async () => false } })

const ok = { ruleOn: true, chargesEnabled: true, sellerType: 'trader_company', verification: 'confirmed', stripeState: 'enabled', typeReview: false }
test('U5 card eligibility: Stripe capability always; declared type / confirmed status / KYC only while the unconfirmed rule is on; closed always blocks', () => {
  assert.deepEqual(cardEligibility(ok), { eligible: true, reasons: [] })
  const off = { ...ok, ruleOn: false, sellerType: 'unset', verification: 'unconfirmed', stripeState: 'unknown', typeReview: true }
  assert.equal(cardEligibility(off).eligible, true, 'rule off: today\'s behaviour, nothing legal is enforced')
  assert.deepEqual(cardEligibility({ ...off, chargesEnabled: false }).reasons, ['connect_not_ready'])
  assert.ok(cardEligibility({ ...off, stripeState: 'closed' }).reasons.includes('stripe_closed'))
  assert.deepEqual(cardEligibility({ ...ok, sellerType: 'unset' }).reasons, ['seller_type_unset'])
  assert.deepEqual(cardEligibility({ ...ok, verification: 'pending' }).reasons, ['verification_not_confirmed'])
  assert.deepEqual(cardEligibility({ ...ok, verification: 'restricted' }).reasons, ['verification_not_confirmed'])
  assert.deepEqual(cardEligibility({ ...ok, stripeState: 'verification_pending' }).reasons, ['stripe_not_enabled'])
  assert.deepEqual(cardEligibility({ ...ok, typeReview: true }).reasons, ['entity_type_review'])
  assert.equal(cardEligibility({ ...ok, sellerType: 'hobbyist' }).eligible, true, 'a hobbyist is not excluded by type alone: the legal status is not decided here')
})

const SHOP = '00000000-0000-0000-0000-0000000000a1', SHOP2 = '00000000-0000-0000-0000-0000000000a2', SHOP3 = '00000000-0000-0000-0000-0000000000a3'
const OWNER = '00000000-0000-0000-0000-0000000000b1', OWNER2 = '00000000-0000-0000-0000-0000000000b2', STAFF = '00000000-0000-0000-0000-0000000000f1'
async function legacy() {
  const db = new PGlite()
  await db.exec(`create role anon; create role authenticated; create role service_role;
    create schema auth; create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create function public.append_only() returns trigger language plpgsql as $$ begin raise exception 'append-only'; end $$;
    create table public.audit_log(id serial primary key, action text, entity_id text, metadata jsonb);
    create function public.audit_record(p_actor uuid, p_role text, p_action text, p_entity_type text, p_entity_id text, p_outcome text default 'ok', p_metadata jsonb default '{}') returns bigint language plpgsql as $$ begin insert into public.audit_log(action, entity_id, metadata) values (p_action, p_entity_id, p_metadata); return 1; end $$;
    create table public.legal_rules(key text primary key, enabled boolean default false, config jsonb default '{}', description text default '');
    create table public.legal_mail_outbox(id uuid primary key default gen_random_uuid(), dedupe_key text, kind text check (kind in ('terms_notice')), state text);
    create table public.profiles(id uuid primary key, email text, is_deactivated boolean default false);
    create table public.consent_records(id bigserial primary key, subject_id uuid, purpose text, decision text);
    create function public.marketing_opted_in(p_user uuid) returns boolean language sql stable as $$ select coalesce((select decision = 'granted' from public.consent_records where subject_id = p_user and purpose = 'marketing_email' order by id desc limit 1), false) $$;
    create table public.shops(id uuid primary key, owner_id uuid, name text, stripe_connect_account_id text, stripe_connect_onboarded boolean default false, stripe_connect_charges_enabled boolean default false, stripe_connect_payouts_enabled boolean default false);
    create table public.seller_profiles(shop_id uuid primary key references public.shops(id), seller_type text not null default 'unset', verification_status text not null default 'unconfirmed', declared_trader boolean);
    create table public.orders(id uuid primary key, shop_id uuid, status text);
    create table public.commission_charges(charge_id text, shop_id uuid, reconcile_needed boolean default false);
    create table public.privacy_requests(id uuid primary key default gen_random_uuid(), subject_id uuid, kind text, status text default 'received', identity_verified_at timestamptz);
    grant select, insert, update, delete on all tables in schema public to service_role; grant usage, select on all sequences in schema public to service_role;
    insert into shops values ('${SHOP}', '${OWNER}', 'Свързан и активен', 'acct_1', true, true, true), ('${SHOP2}', '${OWNER2}', 'Свързан, чака', 'acct_2', false, false, false), ('${SHOP3}', '${OWNER2}', 'Без Stripe', null, false, false, false);
    insert into seller_profiles values ('${SHOP}', 'hobbyist', 'confirmed', false), ('${SHOP2}', 'unset', 'unconfirmed', null), ('${SHOP3}', 'trader_company', 'pending', true);`)
  return db
}
const q = async (db, sql, p) => (await db.query(sql, p)).rows
const fp = async db => createHash('sha256').update(JSON.stringify([await q(db, 'select * from shops order by id'), await q(db, 'select shop_id, seller_type, verification_status, declared_trader from seller_profiles order by shop_id')])).digest('hex')
const migrate = db => db.exec(src('supabase/production/005j-07-connect.sql'))

test('U6 migration is additive and idempotent: shops and declared type/status are byte-identical; the mirror is only back-filled from existing flags', async () => {
  const db = await legacy(); const before = await fp(db)
  await migrate(db)
  assert.equal(await fp(db), before, 'no existing value changed')
  const m = Object.fromEntries((await q(db, 'select shop_id, stripe_state from seller_profiles')).map(r => [r.shop_id, r.stripe_state]))
  assert.deepEqual(m, { [SHOP]: 'enabled', [SHOP2]: 'unknown', [SHOP3]: 'not_connected' })
  await q(db, `select seller_stripe_sync($1,'info_required','individual')`, [SHOP2]); await migrate(db)
  assert.equal((await q(db, 'select stripe_state from seller_profiles where shop_id=$1', [SHOP2]))[0].stripe_state, 'info_required', 're-running never overwrites a synced state')
  assert.equal(await fp(db), before)
  await db.exec(src('supabase/production/005j-07-rollback.sql'))
  assert.equal(await fp(db), before, 'rollback leaves the original data untouched')
})

test('U5 sync: mirrors Stripe, flags a declared-type mismatch for review without changing anything, audits only real changes', async () => {
  const db = await legacy(); await migrate(db)
  assert.equal((await q(db, `select seller_stripe_sync($1,'enabled','company') c`, [SHOP]))[0].c, false, 'same state: no change event')
  let p = (await q(db, 'select * from seller_profiles where shop_id=$1', [SHOP]))[0]
  assert.equal(p.stripe_type_review, true, 'hobbyist declared but Stripe says company'); assert.equal(p.seller_type, 'hobbyist'); assert.equal(p.verification_status, 'confirmed')
  assert.equal((await q(db, `select seller_stripe_sync($1,'enabled','individual') c`, [SHOP3]))[0].c, true)
  p = (await q(db, 'select * from seller_profiles where shop_id=$1', [SHOP3]))[0]; assert.equal(p.stripe_type_review, true, 'trader_company vs individual'); assert.equal(p.seller_type, 'trader_company')
  await q(db, `select seller_stripe_sync($1,'enabled','company')`, [SHOP3]); assert.equal((await q(db, 'select stripe_type_review from seller_profiles where shop_id=$1', [SHOP3]))[0].stripe_type_review, false)
  await q(db, `select seller_stripe_sync($1,'enabled',null)`, [SHOP2]); assert.equal((await q(db, 'select stripe_type_review from seller_profiles where shop_id=$1', [SHOP2]))[0].stripe_type_review, false, 'unset type: nothing to compare')
  assert.equal((await q(db, `select seller_stripe_sync('${STAFF}','enabled','company') c`))[0].c, false, 'unknown shop is ignored')
  assert.ok((await q(db, `select count(*)::int c from audit_log where action='seller.stripe_state'`))[0].c >= 3)
})

test('G4 Stripe link end: needs the owner\'s verified erasure request, confirmation and no blockers; archives, stops card payments, is final', async () => {
  const db = await legacy(); await migrate(db)
  const req = (await q(db, `insert into privacy_requests(subject_id, kind) values ('${OWNER}','erasure') returning id`))[0].id
  const unlink = (c = 'UNLINK:' + SHOP.slice(0, 8)) => q(db, `select connect_unlink($1,$2,$3,$4,'super_admin') r`, [SHOP, req, c, STAFF])
  await assert.rejects(unlink(), /identity_not_verified/)
  await db.exec(`update privacy_requests set identity_verified_at = now()`)
  await assert.rejects(unlink('nope'), /confirmation_required/)
  await db.exec(`insert into orders values (gen_random_uuid(), '${SHOP}', 'new')`)
  assert.equal((await q(db, `select connect_unlink_check($1,false) c`, [SHOP]))[0].c.can_unlink, false)
  await assert.rejects(unlink(), /unlink_blocked/); assert.equal((await q(db, 'select stripe_connect_account_id a from shops where id=$1', [SHOP]))[0].a, 'acct_1', 'blocked: untouched')
  await db.exec(`update orders set status='completed'; insert into commission_charges values ('ch_1','${SHOP}', true)`)
  await assert.rejects(unlink(), /unlink_blocked/)
  await db.exec(`update commission_charges set reconcile_needed=false`)
  await assert.rejects(q(db, `select connect_unlink($1,$2,$3,$4,'super_admin')`, [SHOP, req, 'UNLINK:deadbeef', STAFF]), /confirmation_required/)
  await unlink()
  const s = (await q(db, 'select stripe_connect_account_id a, stripe_connect_charges_enabled c, name from shops where id=$1', [SHOP]))[0]; assert.deepEqual([s.a, s.c, s.name], [null, false, 'Свързан и активен'])
  assert.equal((await q(db, 'select account_id from connect_link_archive'))[0].account_id, 'acct_1', 'the old account id is kept as history')
  assert.equal((await q(db, 'select stripe_state from seller_profiles where shop_id=$1', [SHOP]))[0].stripe_state, 'not_connected')
  await assert.rejects(unlink(), /not_found/, 'nothing left to end')
  await assert.rejects(db.query(`update connect_link_archive set live=true`), /append-only/)
  const other = (await q(db, `insert into privacy_requests(subject_id, kind, identity_verified_at) values ('${OWNER}','access', now()) returning id`))[0].id
  await assert.rejects(q(db, `select connect_unlink($1,$2,$3,$4,'super_admin')`, [SHOP2, other, 'UNLINK:' + SHOP2.slice(0, 8), STAFF]), /not_found/, 'another person\'s shop / wrong request kind')
})

test('G2: marketing recipients are exactly the latest-granted, active users; browser roles cannot call the new functions', async () => {
  const db = await legacy(); await migrate(db)
  await db.exec(`insert into profiles values ('${OWNER}','a@x.test',false), ('${OWNER2}','b@x.test',false), ('${STAFF}','c@x.test',true), (gen_random_uuid(),'d@x.test',false);
    insert into consent_records(subject_id, purpose, decision) values ('${OWNER}','marketing_email','granted'), ('${OWNER2}','marketing_email','granted'), ('${OWNER2}','marketing_email','withdrawn'),
      ('${STAFF}','marketing_email','granted'), ('${OWNER}','analytics','denied')`)
  assert.deepEqual((await q(db, 'select email from marketing_recipients()')).map(r => r.email), ['a@x.test'], 'withdrawn, deactivated and never-asked people are excluded')
  await db.exec(`set role authenticated`)
  for (const f of ['marketing_recipients()', "seller_stripe_sync(gen_random_uuid(),'enabled',null)", 'connect_unlink_check(gen_random_uuid(), false)']) await assert.rejects(db.query(`select ${f}`), /permission denied/, f)
  await assert.rejects(db.query('select * from connect_link_archive'), /permission denied/)
  await db.exec('reset role')
})

test('source: card payments are gated server-side; onboarding needs a declared type only while the rule is on; no Stripe write in the closing path; marketing cannot skip consent', () => {
  const r = f => src('src/' + f)
  assert.match(r('app/api/stripe/order-checkout/route.ts'), /loadCardEligibility\(admin, shop\.id, context\.live\)\)\.eligible/)
  assert.match(r('app/(main)/listings/[id]/page.tsx'), /loadCardEligibility/)
  const onboard = r('app/api/stripe/connect/onboard/route.ts'); assert.match(onboard, /ruleEnabled\('seller_type_form'\)/); assert.match(onboard, /trader_company' \? 'company' : 'individual'/)
  const close = r('app/api/admin/privacy/[id]/connect-close/route.ts')
  assert.ok(!/accounts\.(close|reject|del|update)|transfers|payouts\.create|refunds|accountLinks|rawRequest/.test(close), 'read-only towards Stripe')
  assert.match(close, /staffGate\('privacy_requests', 'super_admin'\)/); assert.match(close, /stripe_check_failed/, 'an unclear Stripe check blocks')
  const refresh = r('lib/billing/connect.ts').slice(r('lib/billing/connect.ts').indexOf('export async function refreshAccount'), r('lib/billing/connect.ts').indexOf('export async function refreshMappedAccount'))
  assert.ok(!/seller_type|verification_status/.test(refresh), 'the sync never writes the declared type or the status')
  const email = r('app/api/admin/email/route.ts'); assert.ok(!/ruleEnabled|marketing_consent/.test(email)); assert.match(email, /marketing_campaign_audience/)
  assert.match(src('supabase/production/006-02-marketing-campaigns.sql'), /public\.marketing_opted_in\(p\.id\)/)
  assert.match(r('lib/email.ts'), /unsubscribe_link_required/); assert.ok(!/marketing_consent/.test(r('lib/foundation/rules.ts')))
  const cron = r('app/api/cron/connect-sync/route.ts'); assert.match(cron, /PRINTINGBG_CONNECT_SYNC/); assert.ok(!/accounts\.(create|update|close)|transfers|payouts|refunds/.test(cron))
  assert.match(src('supabase/production/005j-07-connect.sql'), /Production/); assert.ok(!/update public\.seller_profiles set seller_type|verification_status =/.test(src('supabase/production/005j-07-connect.sql').replace(/--.*$/gm, '')))
})

test('G4: ending the Stripe link keeps late events, refund recovery and history working (they are keyed by the stored checkout, not by the shop link)', () => {
  const r = f => src('src/lib/billing/' + f)
  assert.ok(!/stripe_connect_account_id|connect_account_id/.test(r('webhook.ts')), 'webhook events resolve the account from billing_checkouts')
  assert.ok(!/connect_account_id/.test(r('reconcile.ts')), 'ledger reconcile uses the account stored on each paid checkout')
  assert.match(r('reconcile.ts'), /account_id/)
  const sql = src('supabase/production/005j-07-connect.sql').replace(/--.*$/gm, '')
  const body = sql.slice(sql.indexOf('function public.connect_unlink('), sql.indexOf('marketing_recipients'))
  assert.ok(!/(update|delete from|insert into)\s+(public\.)?(billing_|commission_|orders|listings)/i.test(body), 'the unlink function never writes financial or order records')
})

test('D37: the seller finance history is still complete after the Stripe link was ended (uses the account stored on each paid checkout)', async () => {
  const chain = data => { const p = new Proxy(function () {}, { get: (_, k) => (k === 'then' ? res => res({ data }) : () => p) }); return p }
  const tx = { source: 'ch_a', amount: 2500, currency: 'eur', fee: 354, net: 2146, fee_details: [{ type: 'application_fee', amount: 250, currency: 'eur' }, { type: 'stripe_fee', amount: 104, currency: 'eur' }] }
  const seen = []
  const stripe = { charges: { retrieve: async (id, _p, o) => { seen.push(o.stripeAccount); return { id, payment_intent: 'pi_a', amount: 2500, currency: 'eur', paid: true, livemode: false, amount_refunded: 0, balance_transaction: tx } } },
    balance: { retrieve: async () => { throw new Error('no balance call without a linked account') } } }
  const admin = { from: t => chain(t === 'shops' ? { stripe_connect_account_id: null } : t === 'billing_checkouts' ? [{ id: 'c1', amount: 2500, fee: 250, charge: 'ch_a', intent: 'pi_a', account_id: 'acct_old' }] : []), rpc: () => chain({ total: 2500, payments: 1 }) }
  const fin = load('src/lib/billing/seller-finance.ts', { '@/lib/stripe': { billing: async () => ({ stripe, admin, live: false }) } })
  const r = await fin.sellerFinance('shop', 'owner')
  assert.deepEqual(seen, ['acct_old'], 'the charge is read from the account stored on the checkout')
  assert.equal(r.linked, false); assert.equal(r.details.net, 2146); assert.equal(r.details.platform, 250); assert.equal(r.pending, null)
  assert.equal(r.totals, 2500)
})

test('D37: expand/contract split, data-preserving rollback, ad/promotion guard, official webhook routes (source checks)', () => {
  const sql = f => src('supabase/production/' + f).replace(/--.*$/gm, '')
  // expand steps withdraw nothing; the contract step is the only one that does
  for (const f of ['005j-00-foundation.sql', '005j-01-public-access.sql', '005j-02-owner-id-protection.sql']) assert.ok(!/revoke\s+select\s*(\(owner_id\))?\s+on\s+public\.shops/i.test(sql(f)), f + ' is EXPAND-only')
  assert.match(sql('005j-08-contract-shops-columns.sql'), /revoke select \(owner_id\) on public\.shops from anon/); assert.match(sql('005j-08-contract-shops-columns.sql'), /Missing expand steps/)
  assert.match(sql('005j-08-rollback.sql'), /grant select on public\.shops to anon, authenticated/)
  // rollback never deletes data: tables are moved, functions dropped without cascade
  const rb = sql('005j-rollback.sql')
  assert.ok(!/drop table|truncate|delete from/i.test(rb), 'rollback never drops a table or rows'); assert.match(rb, /set schema/); assert.ok(!/drop function[^;]*cascade/i.test(rb)); assert.match(rb, /allow_production/)
  assert.match(src('supabase/production/005i-02-protect-featured.sql'), /is_featured is distinct from old\.is_featured/)
  // promotion/ads are staff-only in the app routes
  for (const f of ['src/app/api/admin/ads/route.ts', 'src/app/api/admin/ads/[id]/route.ts']) assert.match(src(f), /hasMinRole\(role, 'operator'\)/)
  // runbook names the real endpoints
  const rbk = src('docs/mission-005j-production-runbook.md'); for (const e of ['/api/stripe/live/platform', '/api/stripe/live/connected', '/api/stripe/live/accounts']) assert.ok(rbk.includes(e), e)
})
