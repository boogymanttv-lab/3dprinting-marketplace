// Mission 005C — idempotent SANDBOX-only seed so the SEO regression tests have the production category slugs
// and a Varna shop. Refuses to run unless the Supabase URL is the Sandbox project. Run from the repo root:
//   node test/fixtures/005c-seo-sandbox-seed.mjs
import { readFileSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'
const env = Object.fromEntries(readFileSync('.env.development.local', 'utf8').split(/\r?\n/).filter(l => /^[A-Z_]+=/.test(l))
  .map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^"|"$/g, '')]))
if (!new URL(env.NEXT_PUBLIC_SUPABASE_URL).hostname.startsWith('hyhy')) throw new Error('Refusing to seed: not the Sandbox project')
const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })

// A Varna shop: move one synthetic fixture shop (and its listings) to Варна so /grad/varna has real content.
const { data: shop } = await db.from('shops').select('id, city').eq('slug', 'staging-synthetic-clock').maybeSingle()
if (shop && shop.city !== 'Варна') {
  await db.from('shops').update({ city: 'Варна' }).eq('id', shop.id).throwOnError()
  await db.from('listings').update({ city: 'Варна' }).eq('shop_id', shop.id).throwOnError()
}

console.log('Varna shop seeded')

// Categories: the Sandbox service role has no INSERT privilege on public.categories (hardened), and this script
// does not grant one. Run this part only after the owner approves granting it or seeding the rows another way.
if (process.argv.includes('--categories')) {
const tree = {
    uslugi: { name: 'Услуги', icon: '🛠️', subs: { '3d-dizain': '3D дизайн', skanirane: '3D сканиране', 'printnirane-poruchka': 'Печат по поръчка' } },
    'printirati-izdeliq': { name: 'Принтирани изделия', icon: '🧩', subs: { gaming: 'Гейминг', 'phone-accessories': 'Аксесоари за телефони', 'chasti-komponenti': 'Части и компоненти' } },
  }
  for (const [slug, p] of Object.entries(tree)) {
    let { data: parent } = await db.from('categories').select('id').eq('slug', slug).maybeSingle()
    if (!parent) ({ data: parent } = await db.from('categories').insert({ name: p.name, slug, icon: p.icon, parent_id: null, sort_order: 50 }).select('id').single().throwOnError())
    for (const [sub, name] of Object.entries(p.subs)) {
      const { data: ex } = await db.from('categories').select('id').eq('slug', sub).maybeSingle()
      if (!ex) await db.from('categories').insert({ name, slug: sub, parent_id: parent.id, sort_order: 1 }).throwOnError()
    }
  }
  }
