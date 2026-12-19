import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import ts from 'typescript'

const require = createRequire(import.meta.url)
function load(name, modules, env) {
  const source = readFileSync(new URL('../src/lib/' + name + '.ts', import.meta.url), 'utf8')
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  const exports = {}
  new Function('exports', 'require', 'process', code)(exports, n => modules[n] ?? require(n), { env })
  return exports
}
const delivery = load('email-delivery', {}, {})
function mail(env) {
  const budget = load('email-budget', { '@/lib/email-delivery': delivery }, env)
  return load('foundation/legal-mail', {
    '@/lib/email-delivery': delivery, '@/lib/email-budget': budget,
    '@/lib/email': { renderLegalMail: m => m, sendLegalMail: () => { throw Error('unexpected live send') } },
  }, env)
}
function database() {
  const rows = [
    { id: 'seller', kind: 'seller_verification', state: 'pending', to_email: 'seller@example.test', subject: 's', body: 'b', attempts: 0 },
    { id: 'other', kind: 'complaint_response', state: 'pending', to_email: 'other@example.test', subject: 's', body: 'b', attempts: 0 },
  ]
  const db = { rows, rpc: async name => name === 'email_budget_status'
    ? { data: { daily_used: 0, monthly_used: 0, daily_limit: 100, monthly_limit: 3000, external_daily: 0, external_monthly: 0 } }
    : { data: true } }
  db.from = () => {
    let filters = [], patch, max = Infinity, head = false, single = false
    const q = {
      select: (_, opts) => { head = opts?.head ?? false; return q },
      eq: (k, v) => { filters.push(r => r[k] === v); return q },
      gt: (k, v) => { filters.push(r => r[k] != null && r[k] > v); return q },
      gte: (k, v) => { filters.push(r => r[k] != null && r[k] >= v); return q },
      or: expression => { const [nil, lt] = expression.split(','); const k = nil.split('.')[0], v = lt.slice((k + '.lt.').length); filters.push(r => r[k] == null || r[k] < v); return q },
      order: () => q, limit: n => { max = n; return q },
      update: p => { patch = p; return q }, maybeSingle: () => { single = true; return q },
      throwOnError: async () => run(),
      then: (resolve, reject) => Promise.resolve(run()).then(resolve, reject),
    }
    function run() {
      const found = rows.filter(r => filters.every(f => f(r))).slice(0, max)
      if (patch) found.forEach(r => Object.assign(r, patch))
      return head ? { count: found.length } : { data: single ? found[0] ?? null : found }
    }
    return q
  }
  return db
}
test('seller-only delivery never claims unrelated mail and does not resend sent rows', async () => {
  const db = database(), sent = [], worker = mail({ STRIPE_MODE: 'sandbox' })
  const options = { sellerOnly: true, testTransport: async m => { sent.push(m.to); return 'test-id' } }
  assert.equal((await worker.drainLegalMail(db, options)).testSent, 1)
  assert.equal((await worker.drainLegalMail(db, options)).testSent, 0)
  assert.deepEqual(sent, ['seller@example.test'])
  assert.equal(db.rows[1].state, 'pending')
})
test('live seller delivery requires the shared budget', async () => {
  await assert.rejects(mail({ STRIPE_MODE: 'live', PRINTINGBG_ENABLE_LEGAL_EMAIL: 'true' })
    .drainLegalMail(database(), { sellerOnly: true }), /Shared email budget/)
})
