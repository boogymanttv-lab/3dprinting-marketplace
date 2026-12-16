// Mission 005C — Sandbox-only fixture: the two Production categories the SEO tests rely on (uslugi, printirati-izdeliq)
// and their sub-categories. Uses the Sandbox owner database connection (not the API roles), so NO grant is added to
// service_role/authenticated and permanent privileges are unchanged. Idempotent. Refuses any non-Sandbox database.
// Remove again with:  delete from public.categories where slug in (<slugs below>) and not exists (listing uses it).
import fs from 'fs'; import { createRequire } from 'module'
const require = createRequire((process.env.PG_MODULE_DIR || process.cwd()) + '/package.json'); const pg = require('pg')
const env = Object.fromEntries(fs.readFileSync('.env.development.local', 'utf8').split('\n').filter(l => l.includes('=') && !l.startsWith('#')).map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^"|"$/g, '')]))
const url = env.PRINTINGBG_SANDBOX_DATABASE_URL, ref = env.PRINTINGBG_SANDBOX_SUPABASE_REF
if (!url || !ref || !url.includes(ref) || !ref.startsWith('hyhy')) { console.error('Refusing: not the Sandbox database'); process.exit(2) }
const tree = {
  uslugi: ['Услуги', '🛠️', 7, { '3d-dizain': '3D дизайн', skanirane: '3D сканиране', 'printnirane-poruchka': 'Печат по поръчка' }],
  'printirati-izdeliq': ['Принтирани изделия', '🧩', 8, {
    pets: 'Домашни любимци', bijuta: 'Бижута', 'sports-fitness': 'Спорт и фитнес', instrumenti: 'Инструменти', 'garden-outdoor': 'Градина и двор',
    office: 'Офис', kitchen: 'Кухня', 'car-accessories': 'Автоаксесоари', cosplay: 'Косплей', 'phone-accessories': 'Аксесоари за телефони',
    'igrachki-figurki': 'Играчки и фигурки', 'chasti-komponenti': 'Части и компоненти', dekoracii: 'Декорации', gaming: 'Гейминг', education: 'Образование' }],
}
// The Sandbox project still has the older parent slug `printed-items` (with older sub-category slugs such as `gaming`).
// Production calls the same parent `printirati-izdeliq`; slugs are unique, so the parent is renamed to match Production
// instead of creating a duplicate (a duplicate would make `gaming` etc. unavailable under the Production slug).
const c = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } }); await c.connect()
let added = 0
await c.query(`delete from public.categories where parent_id = (select id from public.categories where slug='printirati-izdeliq')
  and exists (select 1 from public.categories o where o.slug='printed-items')
  and not exists (select 1 from public.listings l where l.category_id = public.categories.id)`)
await c.query(`delete from public.categories where slug='printirati-izdeliq' and exists (select 1 from public.categories o where o.slug='printed-items')
  and not exists (select 1 from public.categories ch where ch.parent_id = public.categories.id)`)
await c.query(`update public.categories set slug='printirati-izdeliq', name='Принтирани изделия' where slug='printed-items'`)
for (const [slug, [name, icon, order, subs]] of Object.entries(tree)) {
  await c.query(`insert into public.categories (name, slug, icon, sort_order) select $1,$2,$3,$4 where not exists (select 1 from public.categories where slug=$2)`, [name, slug, icon, order])
  const { rows: [p] } = await c.query('select id from public.categories where slug=$1', [slug])
  let i = 1
  for (const [s, n] of Object.entries(subs)) { const r = await c.query(`insert into public.categories (name, slug, parent_id, sort_order) select $1,$2,$3,$4 where not exists (select 1 from public.categories where slug=$2)`, [n, s, p.id, i++]); added += r.rowCount }
}
console.log('sub-categories added:', added)

// City pages (/grad/<slug>) return 404 for a city without a shop or listing, as in Production. The test priority list
// needs Шумен, Русе and Пловдив to have content; three synthetic Sandbox shops (and their listings) are placed there.
const cities = { 'security-rc-8b22b3d41b': 'Шумен', 'security-rc-c6e2ea107c': 'Русе', 'security-rc-36503662c0': 'Пловдив' }
for (const [slug, city] of Object.entries(cities)) {
  await c.query('update public.shops set city=$1 where slug=$2', [city, slug])
  await c.query('update public.listings set city=$1 where shop_id=(select id from public.shops where slug=$2)', [city, slug])
}
console.log('cities placed'); await c.end()
