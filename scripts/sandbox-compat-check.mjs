// 005J D37: page-level compatibility check of ONE running site version (old = main build, new = this branch) against the current Sandbox schema stage.
//   node scripts/sandbox-compat-check.mjs <baseUrl> <label>      exit 1 when any page fails
// Signs in with the local Sandbox review accounts (password grant) and sends the Supabase session cookie, exactly like a browser. Reads only.
import { readFileSync } from 'node:fs'
const R = new URL('../', import.meta.url).pathname.replace(/^\/(\w:)/, '$1')
const env = Object.fromEntries(readFileSync(R + '.env.development.local', 'utf8').split(/\r?\n/).filter(l => /^[A-Z_0-9]+=/.test(l)).map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^["']|["']$/g, '')]))
if (env.PRINTINGBG_SANDBOX_SUPABASE_REF === 'gyzjiwuaczfjrkztwjzm') throw new Error('prod')
const [base, label, allow = ''] = process.argv.slice(2); const ref = new URL(env.NEXT_PUBLIC_SUPABASE_URL).hostname.split('.')[0]; const allow404 = allow.split(',').filter(Boolean) // routes that do not exist in that site version const ref = new URL(env.NEXT_PUBLIC_SUPABASE_URL).hostname.split('.')[0]
const acc = Object.fromEntries(readFileSync(process.env.USERPROFILE + '/.3dprintingbg-sandbox-review-accounts.txt', 'utf8').split(/\r?\n/).map(l => l.trim().split(/\s+/)).filter(p => ['buyer', 'maker', 'admin'].includes(p[0])).map(p => [p[0], { email: p[1], pw: p[2] }]))
async function cookieFor(a) {
  const r = await fetch(env.NEXT_PUBLIC_SUPABASE_URL + '/auth/v1/token?grant_type=password', { method: 'POST', headers: { apikey: env.NEXT_PUBLIC_SUPABASE_ANON_KEY, 'content-type': 'application/json' }, body: JSON.stringify({ email: a.email, password: a.pw }) })
  const v = 'base64-' + Buffer.from(JSON.stringify(await r.json())).toString('base64url'), name = 'sb-' + ref + '-auth-token', parts = v.match(/.{1,3000}/g)
  return parts.length === 1 ? `${name}=${v}` : parts.map((p, i) => `${name}.${i}=${p}`).join('; ')
}
const cookies = { anon: '', buyer: await cookieFor(acc.buyer), maker: await cookieFor(acc.maker), admin: await cookieFor(acc.admin) }
const L = '55b3c47c-92cb-4800-968a-8325f76f0991', S = 'sandbox-onboarding-shop-fhhu', C = 'filament'
const pages = { anon: ['/', '/listings', '/listings/' + L, '/stores', '/stores/' + S, '/category/' + C, '/cart', '/faq'],
  buyer: ['/account', '/dashboard/my-orders', '/messages', '/favorites', '/cart'],
  maker: ['/dashboard', '/dashboard/listings', '/dashboard/orders', '/dashboard/settings', '/dashboard/subscription', '/dashboard/payments', '/dashboard/stats', '/dashboard/invoices'],
  admin: ['/admin', '/admin/shops', '/admin/listings', '/admin/orders', '/admin/users', '/admin/plans', '/admin/ads'] }
const BAD = /Application error|Internal Server Error|permission denied|42501|Опитай отново/i
let fails = 0
for (const [who, list] of Object.entries(pages)) for (const p of list) {
  const r = await fetch(base + p, { headers: { cookie: cookies[who] }, redirect: 'manual' }).catch(e => ({ status: 0, text: async () => String(e) }))
  const body = r.status ? await r.text() : ''
  if (process.env.DBG) console.error(JSON.stringify([who, p, r.status, allow404, allow404.includes(p)]))
  if (r.status === 404 && allow404.includes(p)) { console.log('SKIP', label, who, p, '(route not in this version)'); continue }
  const ok = r.status === 200 && !BAD.test(body)
  if (!ok) fails++
  console.log(ok ? 'PASS' : 'FAIL', label, who, p, r.status, ok ? '' : (body.match(BAD)?.[0] ?? ''))
}
console.log('FAILS', fails)
process.exit(fails ? 1 : 0)
