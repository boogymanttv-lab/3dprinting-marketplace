// Mission 005E — Sandbox-only: the legacy credit functions and tables cannot be abused through the API roles.
// Each case runs in a rolled-back transaction with the real anon/authenticated roles; no data is changed.
import fs from 'fs'; import { createRequire } from 'module'
const require = createRequire((process.env.PG_MODULE_DIR || process.cwd()) + '/package.json'); const pg = require('pg')
const env = Object.fromEntries(fs.readFileSync('.env.development.local', 'utf8').split('\n').filter(l => l.includes('=') && !l.startsWith('#')).map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^"|"$/g, '')]))
const url = env.PRINTINGBG_SANDBOX_DATABASE_URL, ref = env.PRINTINGBG_SANDBOX_SUPABASE_REF
if (!url || !ref || !url.includes(ref) || !ref.startsWith('hyhy')) { console.error('Refusing: not the Sandbox database'); process.exit(2) }
const c = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } }); await c.connect()
let pass = 0, fail = 0
const ok = (cond, name) => { if (cond) pass++; else fail++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}`) }
const { rows: [u] } = await c.query(`select id from public.profiles limit 1`)
const as = async (role, sql, params = []) => {
  await c.query('begin')
  try {
    await c.query(`set local role ${role}`)
    if (role === 'authenticated') await c.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: u.id, role })])
    const r = await c.query(sql, params); return { err: null, n: r.rowCount }
  } catch (e) { return { err: e.message, n: 0 } } finally { await c.query('rollback') }
}
const denied = r => r.err && /permission denied|row-level security/.test(r.err)
for (const role of ['anon', 'authenticated']) {
  ok(denied(await as(role, `select public.add_credits($1,1000,'bonus','x',null)`, [u.id])), `${role} cannot call add_credits`)
  ok(denied(await as(role, `select public.spend_credits($1,1,'x',null)`, [u.id])), `${role} cannot call spend_credits`)
  ok(denied(await as(role, `insert into public.credit_balances (user_id, balance) values ($1, 999999) on conflict (user_id) do update set balance=999999`, [u.id])) || (await as(role, `update public.credit_balances set balance=999999`)).n === 0, `${role} cannot write credit_balances`)
  ok(denied(await as(role, `insert into public.credit_transactions (user_id, amount, type) values ($1, 100, 'bonus')`, [u.id])), `${role} cannot insert credit_transactions`)
  ok((await as(role, `update public.credit_transactions set amount = amount`)).n === 0 || denied(await as(role, `update public.credit_transactions set amount = amount`)), `${role} cannot update credit_transactions`)
  ok(denied(await as(role, `insert into public.service_orders (user_id) values ($1)`, [u.id])), `${role} cannot create service_orders`)
}
await c.end(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0)
