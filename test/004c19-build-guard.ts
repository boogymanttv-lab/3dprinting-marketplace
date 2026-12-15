/**
 * Mission 004C.19 — build-time guard (next.config.ts configureNext) for the single-account release.
 * Run: npx tsx test/004c19-build-guard.ts
 * Fixture values only; no secrets.
 */
import configureNext from '../next.config'

const live: Record<string, string> = {
  STRIPE_MODE: 'live', VERCEL_ENV: 'production',
  NEXT_PUBLIC_APP_URL: 'https://www.3dprintingbg.com',
  NEXT_PUBLIC_SUPABASE_URL: 'https://gyzjiwuaczfjrkztwjzm.supabase.co',
  NEXT_PUBLIC_SUPABASE_ANON_KEY: 'sb_publishable_fixture', SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_fixture',
  PRINTINGBG_STRIPE_LIVE_KEY: 'rk_live_fixture', PRINTINGBG_STRIPE_LIVE_ACCOUNT: 'acct_newfixture',
}

let passed = 0, failed = 0
async function test(name: string, env: Record<string, string | undefined>, expectOk: boolean) {
  const saved = { ...process.env }
  for (const k of ['STRIPE_MODE', 'PRINTINGBG_LEGACY_STRIPE_ACCOUNT', 'STRIPE_SECRET_KEY', 'PRINTINGBG_STRIPE_LIVE_KEY']) delete process.env[k]
  Object.assign(process.env, env)
  let ok = true
  try { await configureNext() } catch { ok = false }
  process.env = saved
  const pass = ok === expectOk
  pass ? passed++ : failed++
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}`)
}

async function main() {
  await test('B1 live build without old-account variables succeeds', live, true)
  await test('B2 live build with sk_live_ runtime key fails', { ...live, PRINTINGBG_STRIPE_LIVE_KEY: 'sk_live_fixture' }, false)
  await test('B3 live build on a Preview deployment fails', { ...live, VERCEL_ENV: 'preview' }, false)
  await test('B4 live build with the Sandbox platform account fails', { ...live, PRINTINGBG_STRIPE_LIVE_ACCOUNT: 'acct_1UhCsLPRwYpkvvAO' }, false)
  await test('B5 live build with a foreign Supabase project fails', { ...live, NEXT_PUBLIC_SUPABASE_URL: 'https://otherproject000000000.supabase.co' }, false)
  console.log(`\n${passed} passed, ${failed} failed`)
  process.exit(failed ? 1 : 0)
}
main()
