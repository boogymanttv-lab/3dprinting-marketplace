// Mission 005E — Sandbox-only: Production SQL 005e-09 closes anonymous writes to public.categories and keeps public reads.
// The Production state (RLS off, anon/authenticated may write, one public read policy) is reproduced inside a rolled-back transaction.
import fs from 'fs'; import { createRequire } from 'module'
const require = createRequire((process.env.PG_MODULE_DIR || process.cwd()) + '/package.json'); const pg = require('pg')
const env = Object.fromEntries(fs.readFileSync('.env.development.local', 'utf8').split('\n').filter(l => l.includes('=') && !l.startsWith('#')).map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^"|"$/g, '')]))
const url = env.PRINTINGBG_SANDBOX_DATABASE_URL, ref = env.PRINTINGBG_SANDBOX_SUPABASE_REF
if (!url || !ref || !url.includes(ref) || !ref.startsWith('hyhy')) { console.error('Refusing: not the Sandbox database'); process.exit(2) }
const c = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } }); await c.connect()
let pass = 0, fail = 0
const ok = (cond, name) => { if (cond) pass++; else fail++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}`) }
let role = null
const setRole = async r => { await c.query('reset role'); role = r; if (r) await c.query(`set local role ${r}`) }
const q = async (sql, params = []) => { try { return { rows: (await c.query(sql, params)).rows, err: null } } catch (e) { await c.query('rollback to savepoint t'); if (role) await c.query(`set local role ${role}`); return { rows: [], err: e.message } } }
const file = fs.readFileSync('supabase/production/005e-09-categories-rls.sql', 'utf8')
  .replace(/^begin;\s*$/m, '').replace(/^commit;\s*$/m, '')
  .replace("or to_regclass('public.billing_sandbox') is not null", '') // Sandbox-only: this database carries the Sandbox marker table
await c.query('begin')
try {
  await c.query(`select set_config('printingbg.supabase_project_ref','gyzjiwuaczfjrkztwjzm',true)`)
  // reproduce the Production state
  await c.query(`alter table public.categories disable row level security;
    drop policy if exists staging_public_category_read on public.categories;
    drop policy if exists "Categories are viewable by everyone" on public.categories;
    create policy "Categories are viewable by everyone" on public.categories for select using (true);
    grant select, insert, update, delete, truncate on public.categories to anon, authenticated, service_role`) // Production default ACL
  await c.query('savepoint t')
  const before = (await q('select count(*)::int n from public.categories')).rows[0].n
  await setRole('anon')
  ok(!(await q(`update public.categories set name = name where false`)).err, 'precondition: anon could write before the fix')
  await setRole(null)
  await c.query(file); await c.query('savepoint t')
  await setRole('anon')
  ok((await q('select count(*)::int n from public.categories')).rows[0].n === before, 'anon still reads every category')
  ok((await q(`insert into public.categories (name, slug) values ('x','x-005e')`)).err?.includes('permission denied'), 'anon cannot insert')
  ok((await q(`update public.categories set name = 'x'`)).err?.includes('permission denied'), 'anon cannot update')
  ok((await q(`delete from public.categories`)).err?.includes('permission denied'), 'anon cannot delete')
  await setRole('authenticated')
  ok((await q('select count(*)::int n from public.categories')).rows[0].n === before, 'authenticated still reads every category')
  ok((await q(`delete from public.categories`)).err?.includes('permission denied'), 'authenticated cannot delete')
  await setRole('service_role')
  ok(!(await q(`update public.categories set name = name`)).err, 'service role (admin tools) can still write')
} finally { await c.query('rollback'); await c.end() }
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0)
