// Mission 005C — Sandbox-only test of migration 018 (listing moderation protection) with real RLS roles.
// Every case runs inside a transaction that is rolled back; no Sandbox data is changed.
import fs from 'fs'; import { createRequire } from 'module'
const require = createRequire((process.env.PG_MODULE_DIR || process.cwd()) + '/package.json'); const pg = require('pg')
const env = Object.fromEntries(fs.readFileSync('.env.development.local', 'utf8').split('\n').filter(l => l.includes('=') && !l.startsWith('#')).map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^"|"$/g, '')]))
const url = env.PRINTINGBG_SANDBOX_DATABASE_URL, ref = env.PRINTINGBG_SANDBOX_SUPABASE_REF
if (!url || !ref || !url.includes(ref) || !ref.startsWith('hyhy')) { console.error('Refusing: not the Sandbox database'); process.exit(2) }
const c = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } }); await c.connect()
let pass = 0, fail = 0
const ok = (cond, name) => { if (cond) pass++; else fail++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}`) }
const run = async (uid, sql, params = []) => {           // uid null = service level (postgres)
  await c.query('begin')
  try {
    if (uid) { await c.query('set local role authenticated'); await c.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: uid, role: 'authenticated' })]) }
    const r = await c.query(sql, params); return { rows: r.rowCount, err: null }
  } catch (e) { return { rows: 0, err: e.message } } finally { await c.query('rollback') }
}
const { rows: [flagged] } = await c.query(`select l.id, l.shop_id, s.owner_id from public.listings l join public.shops s on s.id=l.shop_id where l.moderation_status='flagged' limit 1`)
const { rows: [clean] } = await c.query(`select l.id, l.shop_id, s.owner_id from public.listings l join public.shops s on s.id=l.shop_id where l.moderation_status='active' and l.is_active limit 1`)
const { rows: [stranger] } = await c.query(`select id from public.profiles where id not in (select owner_id from public.shops) limit 1`)
const bad = r => r.err && /Protected listing moderation|under moderation/.test(r.err)

for (const [name, sql] of [
  ['owner cannot clear moderation_status', `update public.listings set moderation_status='active' where id=$1`],
  ['owner cannot clear moderation_note', `update public.listings set moderation_note=null where id=$1`],
  ['owner cannot clear flagged_by', `update public.listings set flagged_by=null where id=$1`],
  ['owner cannot clear flagged_at', `update public.listings set flagged_at=null where id=$1`],
  ['owner cannot re-activate a flagged listing', `update public.listings set is_active=true where id=$1`],
  ['owner cannot clear flag AND activate in one call', `update public.listings set moderation_status='active', moderation_note=null, flagged_by=null, flagged_at=null, is_active=true where id=$1`],
]) ok(bad(await run(flagged.owner_id, sql, [flagged.id])), name)

const edit = await run(flagged.owner_id, `update public.listings set title = title || ' ' where id=$1`, [flagged.id])
ok(!edit.err && edit.rows === 1, 'owner can still edit content of a flagged listing (stays flagged)')
ok(bad(await run(clean.owner_id, `update public.listings set moderation_status='flagged' where id=$1`, [clean.id])), 'owner cannot set a flag on own listing either')
const arch = await run(clean.owner_id, `update public.listings set is_active=false where id=$1`, [clean.id])
ok(!arch.err && arch.rows === 1, 'owner can archive an unflagged listing')
const edit2 = await run(clean.owner_id, `update public.listings set price = price where id=$1`, [clean.id])
ok(!edit2.err && edit2.rows === 1, 'owner can edit an unflagged listing')
const ins = await run(clean.owner_id, `insert into public.listings (shop_id, title, price, moderation_status) values ($1,'x',1,'flagged')`, [clean.shop_id])
ok(ins.err !== null, 'owner cannot insert a listing as flagged')
const other = await run(stranger.id, `update public.listings set is_active=true where id=$1`, [flagged.id])
ok(other.rows === 0, 'non-owner cannot touch the listing (RLS, 0 rows)')

// legitimate moderator/admin path = service role (postgres here)
const flag = await run(null, `update public.listings set is_active=false, moderation_status='flagged', moderation_note='n', flagged_at=now() where id=$1`, [clean.id])
ok(!flag.err && flag.rows === 1, 'service role can flag a listing (admin flag route)')
const approve = await run(null, `update public.listings set is_active=true, moderation_status='active', moderation_note=null, flagged_by=null, flagged_at=null where id=$1`, [flagged.id])
ok(!approve.err && approve.rows === 1, 'service role can approve / re-activate (admin update/approve route)')

const { rows: after } = await c.query(`select moderation_status, is_active from public.listings where id=$1`, [flagged.id])
ok(after[0].moderation_status === 'flagged' && after[0].is_active === false, 'no test left a change behind')
await c.end(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0)
