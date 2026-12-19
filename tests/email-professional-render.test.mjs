import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import ts from 'typescript'
import * as notice from '../src/lib/plans/transition-notice.mjs'

const require = createRequire(import.meta.url)
const cache = new Map()
function load(name) {
  if (name === './plans/transition-notice.mjs') return notice
  if (cache.has(name)) return cache.get(name)
  const source = readFileSync(new URL('../src/lib/' + name.replace(/^\.\//,'') + '.ts', import.meta.url), 'utf8')
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true } }).outputText
  const loaded = { exports: {} }
  cache.set(name, loaded.exports)
  const localRequire = id => id.startsWith('./') ? load(id) : require(id)
  new Function('require','exports','module',js)(localRequire,loaded.exports,loaded)
  return loaded.exports
}
const { sanitizeEmailFragment, emailFragment, normalizeEmailBody } = load('./email-html')
const { EMAIL_HTML_PREFIX } = load('./marketing-content')
const { marketingMail, contractRichBody, renderContract, validContractBody } = load('./email-composition')

test('rich markup is compact and strips active content and unsafe links', () => {
  const html = sanitizeEmailFragment('<p style="text-align:center;color:red" onclick="alert(1)">Текст</p><p><br></p><script>alert(1)</script><svg onload="x"><script>x</script></svg><a href="javascript:alert(1)">Линк</a><a href="https://example.com/" data-email-cta="true">CTA</a><table><tr><td>Ред</td></tr></table>',true)
  assert.match(html,/text-align:center/)
  assert.match(html,/background:#111111/)
  assert.match(html,/<table/)
  assert.doesNotMatch(html,/onclick|javascript:|<script|<svg|color:red|<p[^>]*><br/)
  assert.doesNotMatch(normalizeEmailBody(EMAIL_HTML_PREFIX + '<img src="https://evil.example/track.png">'), /<img/)
})
test('legacy Markdown and pasted text become structured email HTML', () => {
  const html = emailFragment('## Заглавие\n\n**Важно**\n- първо\n- второ\n\n1. едно\n2. две\n\n| План | Цена |\n| --- | --- |\n| Free | 0 € |\n\n---')
  assert.match(html,/<h3>Заглавие<\/h3>/)
  assert.match(html,/<strong>Важно<\/strong>/)
  assert.match(html,/<ul><li>първо<\/li><li>второ<\/li><\/ul>/)
  assert.match(html,/<ol>/)
  assert.match(html,/<table>/)
  assert.match(html,/<hr/)
  assert.doesNotMatch(html,/##/)
})
test('contract template retains four plans, safe personalization, brand and unsubscribe footer', () => {
  const body = contractRichBody()
  assert.equal(validContractBody(body),true)
  assert.equal(validContractBody(EMAIL_HTML_PREFIX + '<script>{{start}}{{end}}</script>'),false)
  const result = renderContract('Промени',body,{current_cap:null,future_cap:3,excess_count:4},'2026-12-18','2027-01-18')
  for (const plan of ['Free','Build','Build Pro','Business']) assert.ok(result.html.includes(plan))
  assert.match(result.html,/18\.12\.2026/)
  assert.match(result.html,/18\.01\.2027/)
  assert.match(result.html,/\/brand\/v1\/light-logo-transparent-600\.png/)
  assert.match(result.html,/data-email-cta/)
  assert.doesNotMatch(result.html,/\{\{(?:start|end|current_limit|future_limit|affected)\}\}/)
  assert.doesNotMatch(result.body_text,/<table|<p>/)
  assert.match(marketingMail('Тема','Текст','https://example.com/unsubscribe'),/Отпиши се/)
})
