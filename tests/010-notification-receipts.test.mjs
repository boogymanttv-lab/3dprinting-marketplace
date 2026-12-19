import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { PGlite } from '@electric-sql/pglite'

test('notification receipts are private, persistent and idempotent', async () => {
  const db = new PGlite()
  const a = '10000000-0000-4000-8000-000000000001'
  const b = '10000000-0000-4000-8000-000000000002'
  try {
    await db.exec(`create schema auth;
      create role anon; create role authenticated; create role service_role bypassrls;
      create table auth.users(id uuid primary key);
      insert into auth.users values ('${a}'), ('${b}');
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
      $$;
      grant usage on schema auth to authenticated;
      set printingbg.supabase_project_ref = 'gyzjiwuaczfjrkztwjzm';`)
    await db.exec(await readFile(new URL('../supabase/production/010-01-notification-receipts.sql', import.meta.url), 'utf8'))
    await db.exec(`set role service_role;
      insert into notification_receipts values ('${a}', 'ord-one', false), ('${b}', 'ord-one', false);
      insert into notification_receipts values ('${a}', 'ord-one', true)
        on conflict (user_id,item_key) do update set hidden=excluded.hidden;
      insert into notification_receipts values ('${a}', 'ord-one', false) on conflict do nothing;
      reset role;
      set request.jwt.claim.sub = '${a}'; set role authenticated;`)
    assert.deepEqual((await db.query('select user_id, hidden from notification_receipts')).rows, [{ user_id: a, hidden: true }])
    await assert.rejects(db.exec("update notification_receipts set hidden=false"), /permission denied/)
    await db.exec(`reset role; set request.jwt.claim.sub = '${b}'; set role authenticated;`)
    assert.deepEqual((await db.query('select user_id, hidden from notification_receipts')).rows, [{ user_id: b, hidden: false }])
    await db.exec('reset role; set role anon;')
    await assert.rejects(db.query('select * from notification_receipts'), /permission denied/)
  } finally { await db.close() }
})
