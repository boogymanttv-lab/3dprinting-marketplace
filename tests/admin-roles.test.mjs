import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

// Role ranking comes from the real source file, not a copy.
const authSource = readFileSync(new URL('../src/lib/admin-auth.ts', import.meta.url), 'utf8')
const authCode = ts.transpileModule(authSource, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
const authExports = {}
runInNewContext(authCode, { exports: authExports, require: () => ({}) })
const { hasMinRole } = authExports

// Minimum role each admin API route must demand (moderator < operator < super_admin).
const EXPECTED = {
  'listings/[id]/approve': 'moderator',
  'listings/[id]/flag': 'moderator',
  'listings/[id]/update': 'operator',
  'listings/[id]/delete': 'operator',
  'listings/[id]/purge': 'super_admin',
  'orders/[id]/status': 'operator',
  'users/[id]/toggle-deactivate': 'operator',
  'orders/[id]/delete': 'super_admin',
  'users/[id]/delete': 'super_admin',
  'users/[id]/role': 'super_admin',
  'ads': 'operator',
  'ads/[id]': 'operator',
  'ads/review': 'operator',
  'ads/placements': 'super_admin',
  'manufacturing': 'operator',
  'shops/[id]/badges': 'operator',
  'shops/[id]/plan': 'super_admin',
  'shops/bulk-plan': 'super_admin',
  'email': 'super_admin',
  'promo': 'super_admin',
  'plans': 'super_admin',
  'blog': 'super_admin',
  // Later missions: routes behind the shared gates below (the gate helpers are verified separately).
  'billing/export': 'super_admin',
  'sellers/[id]/verification': 'operator',
  'complaints/[id]': 'operator',
  'incidents': 'super_admin',
  'incidents/[id]': 'super_admin',
  'order-complaints/[id]/decide': 'operator',
  'privacy/[id]': 'operator',
  'privacy/[id]/connect-close': 'super_admin',
  'privacy/[id]/erase': 'super_admin',
  'privacy/[id]/export': 'super_admin',
  'restrictions': 'operator',
  'retention': 'super_admin',
  'safety-reports/[id]': 'operator',
  'email-delivery': 'operator',
  'seller-verification/[id]/decide': 'operator',
  'seller-verification/notify': 'super_admin',
  'terms-notices': 'super_admin',
}
// Shared gates: each must itself resolve the session role, rank it with hasMinRole and answer 403 (checked in a test below). The default minimum is the one the helper declares.
const GATES = { staffGate: 'operator', adminGate: 'super_admin', verificationGate: 'operator' }
const GATE_FILES = ['legal-api', 'seller-verification-api']

function routes(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) routes(path, out)
    else if (name === 'route.ts') out.push(path)
  }
  return out
}
const root = new URL('../src/app/api/admin', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')

function required(source) {
  if (/role !== 'super_admin'/.test(source)) return 'super_admin'
  const m = source.match(/hasMinRole\(role, '(moderator|operator|super_admin)'\)/)
  if (m) return m[1]
  const st = source.match(/\bstaffGate\(\s*'[a-z_]+'\s*(?:,\s*'(moderator|operator|super_admin)')?\s*\)/)
  if (st) return st[1] ?? GATES.staffGate
  const g = source.match(/\b(adminGate|verificationGate)\(\s*(?:'(moderator|operator|super_admin)')?\s*\)/)
  if (g) return g[2] ?? GATES[g[1]]
  if (/complaintGate\(\)/.test(source) && /if \(!g\.staff\) return reply\(\{ error: 'Forbidden' \}, 403\)/.test(source)) return 'operator'
  return null
}

test('hasMinRole ranks user < moderator < operator < super_admin', () => {
  const ranks = ['user', 'moderator', 'operator', 'super_admin']
  for (let i = 0; i < ranks.length; i++) for (let j = 0; j < ranks.length; j++) {
    assert.equal(hasMinRole(ranks[i], ranks[j]), i >= j, `${ranks[i]} vs ${ranks[j]}`)
  }
})

test('every admin API route demands exactly the expected minimum role', () => {
  const files = routes(root)
  const seen = new Set()
  for (const file of files) {
    const key = relative(root, file).replace(/\\/g, '/').replace(/\/route\.ts$/, '')
    const source = readFileSync(file, 'utf8')
    assert.ok(key in EXPECTED, `unlisted admin route: ${key}`)
    assert.equal(required(source), EXPECTED[key], `${key} must require ${EXPECTED[key]}`)
    seen.add(key)
  }
  for (const key of Object.keys(EXPECTED)) assert.ok(seen.has(key), `missing route file: ${key}`)
})

test('every exported handler of an admin route reaches a role check before any data access', () => {
  for (const file of routes(root)) {
    const source = readFileSync(file, 'utf8')
    const guardAt = source.search(/getCurrentUserAndRole\(\)|\b(staffGate|adminGate|verificationGate|complaintGate)\(/)
    const dataAt = source.search(/createAdminClient\(\)|from\('/)
    assert.ok(guardAt !== -1, `${file} has no role lookup`)
    assert.ok(dataAt === -1 || guardAt < dataAt || /async function (guard|requireSuper|requireAdmin)/.test(source), `${file} touches data before the role check`)
    assert.ok(/403/.test(source) || /\b(staffGate|adminGate|verificationGate)\(/.test(source), `${file} never answers 403`)
  }
})

test('the shared admin gates resolve the session role, rank it and answer 401/403 before returning', () => {
  for (const f of GATE_FILES) {
    const src = readFileSync(new URL(`../src/lib/foundation/${f}.ts`, import.meta.url), 'utf8')
    for (const gate of ['staffGate', 'adminGate', 'verificationGate'].filter(g => src.includes(`function ${g}(`))) {
      const body = src.slice(src.indexOf(`function ${gate}(`)).split(/\nexport /)[0]
      assert.ok(/getCurrentUserAndRole\(\)/.test(body) && /hasMinRole\(role, min\)/.test(body) && /403/.test(body) && /401/.test(body), `${gate} must check session, role rank, 401 and 403`)
      assert.ok(new RegExp(`min: UserRole = '${GATES[gate]}'`).test(body) || gate === 'staffGate' && /min: UserRole = 'operator'/.test(body), `${gate} default minimum`)
    }
  }
})

test('moderators can flag and approve but not edit, delete or manage', () => {
  assert.ok(hasMinRole('moderator', 'moderator'))
  for (const level of ['operator', 'super_admin']) assert.equal(hasMinRole('moderator', level), false)
})

test('operators cannot reach super_admin actions', () => {
  assert.ok(hasMinRole('operator', 'operator'))
  assert.equal(hasMinRole('operator', 'super_admin'), false)
})

test('admin pages that are super_admin only redirect other roles', () => {
  for (const page of ['blog', 'email', 'plans', 'promo']) {
    const source = readFileSync(new URL(`../src/app/admin/${page}/page.tsx`, import.meta.url), 'utf8')
    assert.match(source, /role !== 'super_admin'\) redirect\('\/admin'\)/, page)
  }
})

test('retired credit routes are gone and credits cannot be created from the admin side', async () => {
  const { existsSync } = await import('node:fs')
  for (const gone of ['src/app/api/admin/credits/grant/route.ts', 'src/app/api/admin/services/route.ts', 'src/app/admin/services/page.tsx']) {
    assert.equal(existsSync(new URL('../' + gone, import.meta.url)), false, gone)
  }
  const grepRpc = (await import('node:child_process')).execSync('git grep -l "add_credits" -- src || true', { cwd: new URL('..', import.meta.url), encoding: 'utf8' }).split('\n').filter(Boolean).sort()
  // 005E: no application code credits balances any more; add_credits stays in the database for history only.
  assert.deepEqual(grepRpc, [])
  const { readFileSync } = await import('node:fs')
  const purchase = readFileSync(new URL('../src/app/api/credits/purchase/route.ts', import.meta.url), 'utf8')
  assert.match(purchase, /410/)
  assert.doesNotMatch(purchase, /createAdminClient|\.rpc\(|\.from\(/)
  const spendRpcs = (await import('node:child_process')).execSync('git grep -nE "rpc\\(.(spend_credits|add_credits|purchase_)" -- src || true', { cwd: new URL('..', import.meta.url), encoding: 'utf8' })
  assert.doesNotMatch(spendRpcs, /api\/credits/)
})
