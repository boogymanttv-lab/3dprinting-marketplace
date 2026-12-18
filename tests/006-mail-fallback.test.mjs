import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
const native = createRequire(import.meta.url)
const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8')
test('transactional status mail falls back only when the budget service is unavailable', async () => {
  class Deferred extends Error { constructor(reason) { super(reason); this.reason = reason; this.until = new Date() } }
  let reason = 'email budget unavailable', sent = 0, queued = 0
  const modules = {
    './email-delivery': { MailDeferred: Deferred, classifySendError: () => new Error('provider') },
    './email-budget': { budgetEnabled: () => true, sendWithBudget: async () => { throw new Deferred(reason) }, enqueueDirect: async () => { queued++ } },
    'resend': { Resend: class { emails = { send: async () => { sent++; return { data: { id: 'fixture' }, error: null } } } } },
    '@/lib/marketing-content': {},
  }
  const out = ts.transpileModule(read('src/lib/email.ts'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText
  const exports = {}
  runInNewContext(out, { exports, require: n => modules[n] ?? native(n), process: { env: {} }, console })
  const data = { buyerName: 'Test', listingTitle: 'Test', status: 'new', statusLabel: 'Нова', orderId: 'fixture' }
  await exports.sendStatusUpdate('test@example.test', data)
  assert.equal(sent,1); assert.equal(queued,0)
  reason = 'daily quota'
  await exports.sendStatusUpdate('test@example.test', data)
  assert.equal(sent,1); assert.equal(queued,1)
})
