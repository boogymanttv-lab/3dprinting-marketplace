// 005J D39: post-apply behavioural check on Production; every probe runs inside a transaction that is ALWAYS rolled back (no data changes).
import { parseEnv } from 'node:util'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
const [cfg, ca] = process.argv.slice(2); const require = createRequire(import.meta.url); const { Client } = require('pg')
const env = parseEnv(readFileSync(cfg, 'utf8')); if (env.PRINTINGBG_PRODUCTION_SUPABASE_REF !== 'gyzjiwuaczfjrkztwjzm') throw new Error('ref')
const u = new URL(env.PRINTINGBG_PRODUCTION_DATABASE_URL)
const c = new Client({ host: u.hostname, port: 5432, database: 'postgres', user: decodeURIComponent(u.username), password: decodeURIComponent(u.password), ssl: { rejectUnauthorized: true, servername: u.hostname, ca: readFileSync(ca, 'utf8') }, connectionTimeoutMillis: 10000 })
await c.connect()
const { rows: [t] } = await c.query("select l.id, s.owner_id from public.listings l join public.shops s on s.id=l.shop_id where l.is_featured is false limit 1")
const probe = async (label, role, sql) => {
  await c.query('begin')
  try {
    if (role) { await c.query(`set local role ${role}`); await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: t.owner_id, role })]) }
    const r = await c.query(sql, [t.id]); console.log(label, '-> ALLOWED rows=' + r.rowCount)
  } catch (e) { console.log(label, '-> BLOCKED', e.code) }
  await c.query('rollback')
}
await probe('owner sets is_featured=true (direct API path)', 'authenticated', 'update public.listings set is_featured=true where id=$1')
await probe('owner edits title/price (normal edit)', 'authenticated', 'update public.listings set title=title, price=price where id=$1')
await probe('admin/service path sets is_featured=true', null, 'update public.listings set is_featured=true where id=$1')
await c.end()
