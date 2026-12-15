#!/usr/bin/env node
// Creates (or refreshes) three review accounts in the SANDBOX Supabase project so the owner can
// sign in locally as a buyer, a maker and an administrator through the normal /login page.
//
//   node scripts/sandbox-review-accounts.mjs            create / refresh, new passwords
//   node scripts/sandbox-review-accounts.mjs --remove   delete the review accounts and their data
//
// Safety:
//  - reads only .env.development.local (the Sandbox file) and refuses to run unless
//    STRIPE_MODE=sandbox and the Supabase URL belongs to PRINTINGBG_SANDBOX_SUPABASE_REF;
//  - refuses when any production variable is present in the environment or the file;
//  - never prints passwords: they go to a file in your home folder, outside the repository.
// The accounts sign in with email + password like any user. No auth check is bypassed.

import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const ENV_FILE = join(process.cwd(), '.env.development.local')
const OUTPUT = join(homedir(), '.3dprintingbg-sandbox-review-accounts.txt')
const ACCOUNTS = [
  { key: 'buyer', email: 'review-buyer@example.com', name: 'Преглед Купувач', role: 'user' },
  { key: 'maker', email: 'review-maker@example.com', name: 'Преглед Производител', role: 'user' },
  { key: 'admin', email: 'review-admin@example.com', name: 'Преглед Администратор', role: 'super_admin' },
]
const SHOP = { slug: 'review-maker-workshop', name: 'Тестова работилница (преглед)', city: 'София' }

function fail(message) {
  console.error(`Refusing to run: ${message}`)
  process.exit(1)
}

if (!existsSync(ENV_FILE)) fail('.env.development.local not found in the current folder')
const env = Object.fromEntries(readFileSync(ENV_FILE, 'utf8').split(/\r?\n/)
  .filter(line => /^[A-Z0-9_]+=/.test(line))
  .map(line => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1).trim().replace(/^"|"$/g, '')]))

const productionKeys = [...Object.keys(env), ...Object.keys(process.env)].filter(key => /PRODUCTION|STRIPE_LIVE/.test(key))
if (productionKeys.length) fail(`production variables present (${[...new Set(productionKeys)].join(', ')})`)
if (env.STRIPE_MODE !== 'sandbox') fail('STRIPE_MODE is not sandbox')
const ref = env.PRINTINGBG_SANDBOX_SUPABASE_REF
const url = env.NEXT_PUBLIC_SUPABASE_URL
if (!ref || !url || new URL(url).hostname !== `${ref}.supabase.co`) fail('the Supabase URL is not the Sandbox project')
if (!env.SUPABASE_SERVICE_ROLE_KEY) fail('missing Sandbox service key')

const { createClient } = await import(pathToFileURL(join(process.cwd(), 'node_modules/@supabase/supabase-js/dist/index.mjs')).href)
const db = createClient(url, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } })

async function findUser(email) {
  for (let page = 1; page < 20; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 200 })
    if (error) throw error
    const match = data.users.find(user => user.email === email)
    if (match || data.users.length < 200) return match ?? null
  }
  return null
}

if (process.argv.includes('--remove')) {
  for (const account of ACCOUNTS) {
    const user = await findUser(account.email)
    if (!user) continue
    await db.from('shops').delete().eq('owner_id', user.id)
    const { error } = await db.auth.admin.deleteUser(user.id)
    console.log(error ? `${account.key}: could not delete (${error.message})` : `${account.key}: deleted`)
  }
  process.exit(0)
}

const lines = [
  '3DPrintingBG Sandbox review accounts (local only, Sandbox Supabase).',
  `Created ${new Date().toISOString()}. Re-run the script to issue new passwords.`,
  'Sign in at http://localhost:3105/login',
  '',
]
const ids = {}
for (const account of ACCOUNTS) {
  const password = randomBytes(18).toString('base64url')
  let user = await findUser(account.email)
  if (user) {
    const { error } = await db.auth.admin.updateUserById(user.id, { password, email_confirm: true })
    if (error) throw error
  } else {
    const { data, error } = await db.auth.admin.createUser({
      email: account.email, password, email_confirm: true, user_metadata: { full_name: account.name },
    })
    if (error) throw error
    user = data.user
  }
  ids[account.key] = user.id
  const { error } = await db.from('profiles').upsert({ id: user.id, email: account.email, full_name: account.name, role: account.role, is_deactivated: false })
  if (error) throw error
  lines.push(`${account.key.padEnd(6)} ${account.email}  ${password}`)
}

// The maker gets a free-plan shop with two listings so the maker area has something to manage.
let { data: shop } = await db.from('shops').select('id').eq('owner_id', ids.maker).maybeSingle()
if (!shop) {
  const created = await db.from('shops').insert({
    owner_id: ids.maker, name: SHOP.name, slug: SHOP.slug, city: SHOP.city,
    description: 'Тестов магазин за локален преглед на таблото на производителя. Само в Sandbox.',
  }).select('id').single()
  if (created.error) throw created.error
  shop = created.data
}
const { data: category } = await db.from('categories').select('id').not('parent_id', 'is', null).limit(1).maybeSingle()
const { count } = await db.from('listings').select('id', { count: 'exact', head: true }).eq('shop_id', shop.id)
if (!count) {
  const { error } = await db.from('listings').insert([
    { shop_id: shop.id, category_id: category?.id ?? null, title: 'Тестова поставка за телефон (преглед)', price: 9.5, material: 'pla', city: 'София', quantity: 5,
      description: 'Тестова обява за локален преглед. Само в Sandbox.' },
    { shop_id: shop.id, category_id: category?.id ?? null, title: 'Тестова кутия с капак (преглед)', price: 18, material: 'petg', city: 'Пловдив', quantity: 3,
      description: 'Тестова обява за локален преглед. Само в Sandbox.' },
  ])
  if (error) throw error
}

writeFileSync(OUTPUT, lines.join('\n') + '\n', { mode: 0o600 })
console.log(`Sandbox review accounts ready (buyer, maker, admin). Passwords written to ${OUTPUT}`)
