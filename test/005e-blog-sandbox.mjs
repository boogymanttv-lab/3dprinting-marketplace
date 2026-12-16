// Mission 005E — Sandbox-only: blog migration (Production file 005e-01) creates the six starter articles as UNPUBLISHED drafts,
// and the table keeps working for the admin (service role) while the public sees only published posts.
// Everything runs in one rolled-back transaction on a re-created blog_posts table; no data is kept.
import fs from 'fs'; import { createRequire } from 'module'
const require = createRequire((process.env.PG_MODULE_DIR || process.cwd()) + '/package.json'); const pg = require('pg')
const env = Object.fromEntries(fs.readFileSync('.env.development.local', 'utf8').split('\n').filter(l => l.includes('=') && !l.startsWith('#')).map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^"|"$/g, '')]))
const url = env.PRINTINGBG_SANDBOX_DATABASE_URL, ref = env.PRINTINGBG_SANDBOX_SUPABASE_REF
if (!url || !ref || !url.includes(ref) || !ref.startsWith('hyhy')) { console.error('Refusing: not the Sandbox database'); process.exit(2) }
const c = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } }); await c.connect()
let pass = 0, fail = 0
const ok = (cond, name) => { if (cond) pass++; else fail++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}`) }
let role = null // a failed statement rolls back to the savepoint, which also reverts SET LOCAL ROLE: restore it
const setRole = async r => { await c.query('reset role'); role = r; if (r) await c.query(`set local role ${r}`) }
const q = async (sql, params = []) => { try { return { rows: (await c.query(sql, params)).rows, err: null } } catch (e) { await c.query('rollback to savepoint t'); if (role) await c.query(`set local role ${role}`); return { rows: [], err: e.message } } }
const file = fs.readFileSync('supabase/production/005e-01-blog.sql', 'utf8')
  .replace(/^begin;\s*$/m, '').replace(/^commit;\s*$/m, '')
  .replace("or to_regclass('public.billing_sandbox') is not null", '') // Sandbox-only: this database carries the Sandbox marker table
await c.query('begin')
try {
  await c.query(`select set_config('printingbg.supabase_project_ref','gyzjiwuaczfjrkztwjzm',true)`)
  await c.query('drop table if exists public.blog_posts cascade') // reproduce Production, where the table does not exist
  await c.query(file)
  await c.query('savepoint t')
  const all = await q('select count(*)::int n, count(*) filter (where is_published)::int pub from public.blog_posts')
  ok(all.rows[0].n === 6 && all.rows[0].pub === 0, 'six starter articles exist, none is published')
  await setRole('anon')
  ok((await q('select count(*)::int n from public.blog_posts')).rows[0].n === 0, 'anon sees no draft')
  ok((await q(`insert into public.blog_posts (slug,title,excerpt,content) values ('x','x','x','x')`)).err?.includes('permission denied'), 'anon cannot insert')
  ok((await q(`update public.blog_posts set is_published = true`)).err?.includes('permission denied'), 'anon cannot publish')
  await setRole('authenticated')
  ok((await q(`delete from public.blog_posts`)).err?.includes('permission denied'), 'authenticated cannot delete')
  await setRole('service_role')
  const ins = await q(`insert into public.blog_posts (slug,title,excerpt,content,is_published) values ('draft-test','t','e','c',false) returning id`)
  ok(!ins.err, 'admin (service role) can create a draft')
  ok(!(await q(`update public.blog_posts set title='t2', is_published=true where slug='draft-test'`)).err, 'admin can edit and publish')
  await setRole('anon')
  ok((await q(`select count(*)::int n from public.blog_posts`)).rows[0].n === 1, 'anon sees exactly the one post the admin published')
  await setRole('service_role')
  ok(!(await q(`delete from public.blog_posts where slug='draft-test'`)).err, 'admin can delete')
} finally { await c.query('rollback'); await c.end() }
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0)
