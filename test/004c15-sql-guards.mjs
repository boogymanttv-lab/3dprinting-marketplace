/**
 * Mission 004C.15 — SQL migration guard tests using PGlite (in-memory PostgreSQL).
 * Run: node test/004c15-sql-guards.mjs
 *
 * Tests the guard DO $$ block from 004c-01-live-billing.sql:
 *  S1  Guard passes with correct printingbg.supabase_project_ref + live_account
 *  S2  Guard fails when printingbg.supabase_project_ref is wrong
 *  S3  Guard fails when printingbg.live_account is missing/empty
 *  S4  Guard fails when printingbg.live_account is the old Maistorix account
 *  S5  Guard fails when billing_sandbox table exists (not Production)
 *  S6  Guard uses SET (session GUC), not psql -v interpolation (:var)
 */

import { PGlite } from '@electric-sql/pglite'

const PROJECT_REF = 'gyzjiwuaczfjrkztwjzm'
const LIVE_ACCOUNT = 'acct_1UmJusA0wL1SSeuB'
const MAISTORIX_ACCOUNT = 'acct_1UhCsLPRwYpkvvAO'

let passed = 0, failed = 0

async function test(name, fn) {
  try {
    await fn()
    console.log(`  PASS  ${name}`)
    passed++
  } catch (err) {
    console.error(`  FAIL  ${name}: ${err?.message ?? String(err)}`)
    failed++
  }
}

function guardSql(extraSetup = '') {
  return `
${extraSetup}
do $$
begin
  if current_setting('printingbg.supabase_project_ref',true) is distinct from '${PROJECT_REF}'
    or coalesce(current_setting('printingbg.live_account',true),'') !~ '^acct_[A-Za-z0-9]+$'
    or current_setting('printingbg.live_account',true) = '${MAISTORIX_ACCOUNT}'
    or to_regclass('public.billing_sandbox') is not null then
    raise exception 'Expected verified Production and confirmed Live account';
  end if;
end $$;
`
}

async function expectError(db, sql, pattern) {
  try {
    await db.exec(sql)
    throw new Error('Expected SQL to raise an exception but it did not')
  } catch (err) {
    if (err?.message?.includes('Expected SQL to raise')) throw err
    if (pattern && !pattern.test(err?.message ?? '')) {
      throw new Error(`Expected error matching ${pattern}, got: ${err?.message}`)
    }
  }
}

console.log('\n004C.15 SQL Guard Tests (PGlite)\n')

// S1: Guard passes with correct settings
await test('S1  Guard passes with correct ref + live account', async () => {
  const db = new PGlite()
  await db.exec(`SET "printingbg.supabase_project_ref" = '${PROJECT_REF}'; SET "printingbg.live_account" = '${LIVE_ACCOUNT}';`)
  await db.exec(guardSql())
  await db.close()
})

// S2: Guard fails with wrong project ref
await test('S2  Guard fails — wrong project ref', async () => {
  const db = new PGlite()
  await db.exec(`SET "printingbg.supabase_project_ref" = 'wrongref0000000000000'; SET "printingbg.live_account" = '${LIVE_ACCOUNT}';`)
  await expectError(db, guardSql(), /Expected verified Production/)
  await db.close()
})

// S3: Guard fails when live_account is missing
await test('S3  Guard fails — live_account not set', async () => {
  const db = new PGlite()
  await db.exec(`SET "printingbg.supabase_project_ref" = '${PROJECT_REF}';`)
  // live_account defaults to empty — !~ '^acct_...' should fire
  await expectError(db, guardSql(), /Expected verified Production/)
  await db.close()
})

// S4: Guard fails when live_account is old Maistorix platform
await test('S4  Guard fails — Maistorix account rejected', async () => {
  const db = new PGlite()
  await db.exec(`SET "printingbg.supabase_project_ref" = '${PROJECT_REF}'; SET "printingbg.live_account" = '${MAISTORIX_ACCOUNT}';`)
  await expectError(db, guardSql(), /Expected verified Production/)
  await db.close()
})

// S5: Guard fails when billing_sandbox table exists
await test('S5  Guard fails — billing_sandbox marker table present', async () => {
  const db = new PGlite()
  await db.exec(`SET "printingbg.supabase_project_ref" = '${PROJECT_REF}'; SET "printingbg.live_account" = '${LIVE_ACCOUNT}';`)
  await db.exec('create schema if not exists public; create table public.billing_sandbox (id int);')
  await expectError(db, guardSql(), /Expected verified Production/)
  await db.close()
})

// S6: psql -v does NOT set GUC parameters (illustrates why SET is required)
await test('S6  SET command sets GUC; unset returns NULL', async () => {
  const db = new PGlite()
  // Without SET, current_setting with missing_ok=true returns NULL
  const { rows } = await db.query(`SELECT current_setting('printingbg.supabase_project_ref', true) as val`)
  if (rows[0].val !== null) throw new Error('Expected NULL when GUC not set, got ' + rows[0].val)
  // After SET, current_setting returns the value
  await db.exec(`SET "printingbg.supabase_project_ref" = '${PROJECT_REF}';`)
  const { rows: rows2 } = await db.query(`SELECT current_setting('printingbg.supabase_project_ref', true) as val`)
  if (rows2[0].val !== PROJECT_REF) throw new Error('Expected ' + PROJECT_REF + ', got ' + rows2[0].val)
  await db.close()
})

console.log(`\nResults: ${passed} passed, ${failed} failed\n`)
if (failed > 0) process.exit(1)
