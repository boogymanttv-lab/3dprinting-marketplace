/**
 * Mission 005C — offer_count proposal, tested on an in-memory PostgreSQL (PGlite). No remote database.
 * Run: npx tsx test/005c-offer-count.ts
 */
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'

let passed = 0, failed = 0
const ok = (name: string, cond: boolean, note = '') => { if (cond) passed++; else failed++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : '  ' + note}`) }

async function setup() {
  const db = new PGlite()
  await db.exec(`
    create role authenticated; create role anon;
    create schema auth; create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('app.uid', true),'')::uuid $$;
    create table public.requests (id uuid primary key default gen_random_uuid(), buyer_id uuid not null,
      offer_count int not null default 0, updated_at timestamptz not null default now());
    create table public.request_offers (id uuid primary key default gen_random_uuid(),
      request_id uuid not null references public.requests(id) on delete cascade, shop_id uuid not null, owner_id uuid not null);
    alter table public.requests enable row level security; alter table public.request_offers enable row level security;
    create policy r_sel on public.requests for select using (true);
    create policy r_upd on public.requests for update using (auth.uid() = buyer_id);
    create policy o_all on public.request_offers for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);
    grant usage on schema public, auth to authenticated, anon;
    grant select, update on public.requests to authenticated; grant select, insert, delete on public.request_offers to authenticated;
    -- the CURRENT behaviour (migration 007): SECURITY INVOKER
    create function public.increment_request_offer_count() returns trigger language plpgsql as $$
    begin update public.requests set offer_count = offer_count + 1 where id = new.request_id; return new; end $$;
    create trigger on_offer_created after insert on public.request_offers for each row execute procedure public.increment_request_offer_count();
  `)
  return db
}
const B = '00000000-0000-0000-0000-0000000000b1', M = '00000000-0000-0000-0000-0000000000a1', M2 = '00000000-0000-0000-0000-0000000000a2'
const as = async (db: PGlite, uid: string, sql: string) => { await db.exec(`set role authenticated; select set_config('app.uid','${uid}',false);`); try { return await db.query<{ n?: number }>(sql) } finally { await db.exec('reset role') } }

;(async () => {
  const db = await setup()
  const { rows: [{ id: req }] } = await db.query<{ id: string }>(`insert into public.requests(buyer_id) values ('${B}') returning id`)
  await as(db, M, `insert into public.request_offers(request_id, shop_id, owner_id) values ('${req}', gen_random_uuid(), '${M}')`)
  let c = (await db.query<{ n: number }>(`select offer_count n from public.requests where id='${req}'`)).rows[0].n
  ok('BEFORE: invoker trigger leaves offer_count at 0 when a maker inserts (bug reproduced)', c === 0, `got ${c}`)

  await db.exec(readFileSync('supabase/migrations/017_offer_count_security_definer.sql', 'utf8'))
  c = (await db.query<{ n: number }>(`select offer_count n from public.requests where id='${req}'`)).rows[0].n
  ok('AFTER repair: existing row recounted to 1', c === 1, `got ${c}`)

  await as(db, M2, `insert into public.request_offers(request_id, shop_id, owner_id) values ('${req}', gen_random_uuid(), '${M2}')`)
  c = (await db.query<{ n: number }>(`select offer_count n from public.requests where id='${req}'`)).rows[0].n
  ok('maker insert now increments (2 offers)', c === 2, `got ${c}`)

  // INSERT inside one transaction twice -> both counted
  await db.exec(`set role authenticated; select set_config('app.uid','${M}',false);`)
  await db.exec(`insert into public.request_offers(request_id, shop_id, owner_id) values ('${req}', gen_random_uuid(), '${M}'), ('${req}', gen_random_uuid(), '${M}')`)
  await db.exec('reset role')
  c = (await db.query<{ n: number }>(`select offer_count n from public.requests where id='${req}'`)).rows[0].n
  ok('multi-row insert counted per row (4)', c === 4, `got ${c}`)

  await as(db, M, `delete from public.request_offers where owner_id='${M}'`)
  const real = (await db.query<{ n: number }>(`select count(*)::int n from public.request_offers where request_id='${req}'`)).rows[0].n
  c = (await db.query<{ n: number }>(`select offer_count n from public.requests where id='${req}'`)).rows[0].n
  ok('delete decrements and stays equal to real offers', c === real && real === 1, `count ${c}, real ${real}`)

  // RLS unchanged: a maker still cannot update the buyer's request directly
  await db.exec(`set role authenticated; select set_config('app.uid','${M}',false);`)
  const upd = await db.query(`update public.requests set offer_count = 99 where id='${req}' returning id`)
  await db.exec('reset role')
  ok('RLS unchanged: maker cannot update requests directly', upd.rows.length === 0)

  // function is SECURITY DEFINER, fixed search_path, not callable by API roles
  const meta = (await db.query<{ prosecdef: boolean; cfg: string[] | null }>(`select prosecdef, proconfig cfg from pg_proc where proname='sync_request_offer_count'`)).rows[0]
  ok('function is SECURITY DEFINER with search_path fixed to empty', meta.prosecdef === true && (meta.cfg ?? []).some(x => x.replace(/\s/g, '') === 'search_path=""'), JSON.stringify(meta))
  const exec = (await db.query<{ a: boolean; b: boolean; p: boolean }>(`select has_function_privilege('authenticated','public.sync_request_offer_count()','execute') a, has_function_privilege('anon','public.sync_request_offer_count()','execute') b, has_function_privilege('public','public.sync_request_offer_count()','execute') p`)).rows[0]
  ok('EXECUTE revoked from authenticated, anon and public', !exec.a && !exec.b && !exec.p, JSON.stringify(exec))
  const src = readFileSync('supabase/migrations/017_offer_count_security_definer.sql', 'utf8')
  ok('names are schema-qualified in the function body', !/\b(update|from)\s+(?!public\.)requests\b/i.test(src.split('$$')[1]))
  console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0)
})()
