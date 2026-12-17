import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'
import vm from 'node:vm'

// 006: Manufacturing Network. Pure rules come from the real source; guards are checked on the real route sources and the migration.
const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8')
const load = (p, extra = {}) => {
  const out = ts.transpileModule(read(p), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText
  const mod = { exports: {} }
  vm.runInNewContext(out, { module: mod, exports: mod.exports, require: () => ({}), process: { env: {} }, Date, Map, Set, Number, Math, Object, String, Array, TextDecoder, Uint8Array, DataView, JSON, Intl, Error, ...extra })
  return mod.exports
}
const spec = load('src/lib/manufacturing/spec.ts')
const { parseRequestSpec, sniffUpload, binaryStlSizeOk, offerTotal, parseOffer, manufacturingEnabled, mfgErrorResponse } = spec
const { matchShop, matchShops, fitsVolume } = load('src/lib/manufacturing/matching.ts')
const sql = read('supabase/production/006-01-manufacturing-network.sql')
const bytes = (...a) => Uint8Array.from([...a, ...new Array(Math.max(0, 16 - a.length)).fill(0)])
const ascii = s => Uint8Array.from([...s].map(c => c.charCodeAt(0)))

test('flag: off unless exactly "on"', () => {
  assert.equal(manufacturingEnabled({}), false)
  assert.equal(manufacturingEnabled({ PRINTINGBG_MANUFACTURING: 'true' }), false)
  assert.equal(manufacturingEnabled({ PRINTINGBG_MANUFACTURING: 'on' }), true)
})

test('request spec: units converted to mm, all-or-none sizes, closed value lists, dates', () => {
  const base = { title: 'Корпус', description: 'Корпус за електроника с отвори', quantity: 3 }
  const now = new Date('2026-12-17T10:00:00Z')
  const ok = parseRequestSpec({ ...base, unit: 'cm', size_x: 10, size_y: 5, size_z: 2.5, technology: 'fdm', material: 'petg', finishing: ['sanding'], deadline: '2026-12-30' }, now)
  assert.ok(ok.ok); assert.equal(ok.value.size_x_mm, 100); assert.equal(ok.value.size_z_mm, 25)
  assert.equal(parseRequestSpec({ ...base, unit: 'in', size_x: 1, size_y: 1, size_z: 1 }, now).value.size_x_mm, 25.4)
  for (const bad of [{ size_x: 10 }, { technology: 'laser' }, { material: 'gold' }, { finishing: ['x'] }, { quantity: 0 }, { quantity: 1.5 }, { deadline: '2026-12-01' }, { budget_min: 10, budget_max: 5 }, { title: 'ab' }, { description: 'кратко' }, { delivery: 'drone' }, { unit: 'mm', size_x: 9000, size_y: 1, size_z: 1 }]) {
    assert.equal(parseRequestSpec({ ...base, ...bad }, now).ok, false, JSON.stringify(bad))
  }
  assert.equal(parseRequestSpec(base, now).ok, true, 'a request without a model or sizes is valid')
})

test('upload sniffing: the bytes decide, not the extension', () => {
  assert.ok(sniffUpload(bytes(0x50, 0x4b, 3, 4), '3mf'))
  assert.equal(sniffUpload(bytes(0x50, 0x4b, 3, 4), 'stl') && sniffUpload(bytes(0x50, 0x4b, 3, 4), 'png'), null)
  assert.ok(sniffUpload(ascii('ISO-10303-21;HEADER;'), 'step'))
  assert.equal(sniffUpload(ascii('hello world, not a step file'), 'step'), null)
  assert.ok(sniffUpload(ascii('solid cube\n facet normal 0 0 1\n'), 'stl'))
  assert.ok(sniffUpload(ascii('# obj\nv 0 0 0\nv 1 0 0\nf 1 2 3\n'), 'obj'))
  assert.equal(sniffUpload(ascii('MZ\u0090 this is an executable........'), 'obj'), null)
  assert.ok(sniffUpload(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a), 'png'))
  assert.equal(sniffUpload(bytes(0xff, 0xd8, 0xff), 'png'), null)
  assert.equal(sniffUpload(bytes(1, 2), 'stl'), null, 'too short')
})

test('binary STL: size must equal 84 + 50 × triangles', () => {
  const head = new Uint8Array(84); new DataView(head.buffer).setUint32(80, 2, true)
  assert.equal(binaryStlSizeOk(head, 84 + 100), true)
  assert.equal(binaryStlSizeOk(head, 84 + 99), false)
  assert.equal(binaryStlSizeOk(ascii('solid x'), 5), true)
})

test('offer total: unit × qty + services + shipping, exact in cents', () => {
  assert.equal(offerTotal(0.1, 3, [{ name: 'a', price: 0.2 }], 0.3), 0.8)
  assert.equal(offerTotal(12.34, 10, [{ name: 'Боя', price: 5 }, { name: 'Шлайф', price: 2.5 }], 7.99), 138.89)
  const o = parseOffer({ unit_price: '5,50', quantity: 4, services: [{ name: 'Боя', price: 3 }], shipping_price: 2, valid_days: 14, eta_days: 5 })
  assert.ok(o.ok); assert.equal(o.value.unit_price, 5.5)
  for (const bad of [{ unit_price: 0 }, { unit_price: 5, quantity: 0 }, { unit_price: 5, valid_days: 31 }, { unit_price: 5, eta_days: 0 }, { unit_price: 5, services: [{ name: '', price: 1 }] }, { unit_price: 5, services: new Array(9).fill({ name: 'x', price: 1 }) }, { unit_price: 5, shipping_price: -1 }]) {
    assert.equal(parseOffer(bad).ok, false, JSON.stringify(bad))
  }
})

const shop = (o = {}) => ({ shop_id: 'a', is_active: true, city: 'София', rating: 4.8, review_count: 10, accepts_custom: true, admin_disabled: false, technologies: ['fdm'], materials: ['pla', 'petg'], services: ['sanding'],
  max_x_mm: 250, max_y_mm: 250, max_z_mm: 300, capacity_per_week: 50, availability: 'available', lead_days_min: 2, lead_days_max: 5, ...o })
const req = (o = {}) => ({ technology: 'fdm', material: 'petg', finishing: [], needs_modeling: false, size_x_mm: 100, size_y_mm: 100, size_z_mm: 100, quantity: 5, city: 'София', delivery: 'either', deadline: null, ...o })
const now = new Date('2026-12-17T10:00:00Z')

test('matching: hard filters remove shops that cannot do the job', () => {
  assert.ok(matchShop(req(), shop(), now))
  for (const s of [{ accepts_custom: false }, { admin_disabled: true }, { is_active: false }, { availability: 'unavailable' }, { technologies: ['sla'] }, { materials: ['abs'] }, { max_z_mm: 50, max_x_mm: 50, max_y_mm: 50 }]) {
    assert.equal(matchShop(req(), shop(s), now), null, JSON.stringify(s))
  }
  assert.equal(matchShop(req({ needs_modeling: true }), shop(), now), null)
  assert.ok(matchShop(req({ needs_modeling: true }), shop({ services: ['modeling'] }), now))
  assert.ok(fitsVolume([300, 10, 10], [10, 10, 300]), 'orientation is free')
  assert.equal(fitsVolume([300, 300, 10], [250, 250, 300]), false)
})

test('matching: unknown facts are never turned into good news', () => {
  const unknownSize = matchShop(req(), shop({ max_x_mm: null }), now)
  assert.ok(unknownSize.warnings.some(w => w.includes('не са посочени')))
  const fresh = matchShop(req(), shop({ review_count: 1, rating: 5 }), now)
  assert.ok(fresh.warnings.some(w => w.includes('отзиви')), 'a single review is not a reputation')
  assert.ok(!fresh.reasons.some(r => r.includes('Оценка')))
  const seasoned = matchShop(req(), shop(), now)
  assert.ok(seasoned.reasons.some(r => r.includes('Оценка 4.8')))
  assert.ok(seasoned.score > fresh.score)
  assert.ok(!JSON.stringify(seasoned).match(/€|EUR|лв/), 'no prices in a match')
})

test('matching: deadline, city, limits; ranking is deterministic', () => {
  assert.ok(matchShop(req({ deadline: '2026-12-18' }), shop(), now).warnings.some(w => w.includes('кратък')))
  assert.ok(matchShop(req({ deadline: '2027-01-30' }), shop(), now).reasons.some(r => r.includes('срок')))
  assert.ok(matchShop(req({ city: 'Пловдив' }), shop(), now).score < matchShop(req(), shop(), now).score)
  assert.ok(matchShop(req({ quantity: 500 }), shop(), now).warnings.some(w => w.includes('капацитет')))
  const shops = [shop({ shop_id: 'c', rating: 3 }), shop({ shop_id: 'b' }), shop({ shop_id: 'a' })]
  const r1 = matchShops(req(), shops, now); const r2 = matchShops(req(), [...shops].reverse(), now)
  assert.equal(JSON.stringify(r1), JSON.stringify(r2))
  assert.deepEqual(r1.map(m => m.shop_id), ['a', 'b', 'c'])
  assert.equal(matchShops(req(), new Array(40).fill(0).map((_, i) => shop({ shop_id: 's' + String(i).padStart(2, '0') })), now).length, 20)
})

test('error mapping hides internals', () => {
  assert.equal(mfgErrorResponse('request_closed').status, 409)
  assert.equal(mfgErrorResponse('not_owner').status, 403)
  assert.equal(mfgErrorResponse('Офертата е изтекла').status, 409)
  const x = mfgErrorResponse('relation "secret_table" does not exist')
  assert.equal(x.status, 503); assert.ok(!x.error.includes('secret'))
})

test('migration: expand-only, private, no browser writes, guarded', () => {
  assert.match(sql, /allow_production/)
  assert.ok(!/drop table|drop column|truncate|delete from public\./i.test(sql.replace(/drop (trigger|policy)[^;]*;/gi, '')), 'no destructive statements besides replacing own policy/trigger')
  for (const t of ['shop_capabilities', 'request_ops', 'request_files', 'request_matches', 'request_offer_revisions', 'request_offer_comments', 'custom_orders', 'custom_order_events', 'production_photos']) {
    assert.match(sql, new RegExp(`alter table public\\.${t} enable row level security`))
  }
  assert.match(sql, /revoke all on public\.shop_capabilities[^;]*from public, anon, authenticated/)
  assert.match(sql, /'request-files', 'request-files', false/); assert.match(sql, /'production-photos', 'production-photos', false/)
  assert.match(sql, /request_offers_total_check/)
  assert.match(sql, /custom_orders[\s\S]*offer_id uuid not null unique/, 'one production record per offer')
  assert.ok(!/grant (insert|update|delete)[^;]*to (anon|authenticated)/i.test(sql))
  assert.ok(!/grant execute on function public\.(request_offer_submit|custom_order|production_photo|manufacturing_tick)[^;]*authenticated/.test(sql))
  assert.ok(existsFile('supabase/production/006-01-rollback.sql'))
})
function existsFile(p) { try { return statSync(new URL('../' + p, import.meta.url)).isFile() } catch { return false } }

test('routes: flag-gated, own-data checks, no parallel order/payment path', () => {
  const walk = (d, out = []) => { for (const n of readdirSync(d)) { const p = join(d, n); statSync(p).isDirectory() ? walk(p, out) : n === 'route.ts' && out.push(p) } return out }
  const root = new URL('../src/app/api/manufacturing', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
  const files = walk(root)
  assert.ok(files.length >= 7)
  for (const f of files) {
    const src = readFileSync(f, 'utf8')
    if (/files\/\[id\]/.test(f.replace(/\\/g, '/'))) assert.match(src, /manufacturingEnabled\(\)/)
    else assert.match(src, /mfgContext\(\)/, f)
    assert.ok(!/stripe/i.test(src), 'no payment code in ' + f)
  }
  const accept = read('src/app/api/requests/[id]/accept/route.ts')
  assert.match(accept, /accept_request_offer/); assert.match(accept, /@\/app\/api\/orders\/route/)
  assert.ok(!/from\('orders'\)\.insert/.test(accept), 'orders are created only by the existing route')
  const stage = read('src/app/api/manufacturing/orders/[id]/route.ts')
  assert.match(stage, /@\/app\/api\/orders\/\[id\]\/status\/route/); assert.ok(!/from\('orders'\)\.update/.test(stage))
  for (const p of ['src/app/api/cron/manufacturing/route.ts']) assert.match(read(p), /cronGate\(request, \{ enabled: manufacturingEnabled\(\) \}\)/)
  assert.ok(!/sendEmail|resend|sendOrder/i.test(read('src/lib/manufacturing/feed.ts') + read('src/app/api/cron/manufacturing/route.ts')), 'no mass e-mail')
  const files2 = read('src/app/api/manufacturing/requests/[id]/files/route.ts')
  assert.match(files2, /sniffUpload/); assert.match(files2, /request_file_register/)
})
