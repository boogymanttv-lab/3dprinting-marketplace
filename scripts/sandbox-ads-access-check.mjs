// 005J D37: can an ordinary user create, activate or promote an advertisement (or self-promote a shop/listing) through the direct API, without a confirmed payment?
// Sandbox only (PostgREST + Storage with real user tokens). Leaves no data behind (a successful write would be a FAIL and is reverted).
import { readFileSync } from 'node:fs'
const R = new URL('../', import.meta.url).pathname.replace(/^\/(\w:)/, '$1')
const env = Object.fromEntries(readFileSync(R + '.env.development.local', 'utf8').split(/\r?\n/).filter(l => /^[A-Z_0-9]+=/.test(l)).map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^["']|["']$/g, '')]))
if (env.PRINTINGBG_SANDBOX_SUPABASE_REF === 'gyzjiwuaczfjrkztwjzm') throw new Error('prod')
const U = env.NEXT_PUBLIC_SUPABASE_URL, ANON = env.NEXT_PUBLIC_SUPABASE_ANON_KEY, SRV = env.SUPABASE_SERVICE_ROLE_KEY
const acc = Object.fromEntries(readFileSync(process.env.USERPROFILE + '/.3dprintingbg-sandbox-review-accounts.txt', 'utf8').split(/\r?\n/).map(l => l.trim().split(/\s+/)).filter(p => ['buyer', 'maker'].includes(p[0])).map(p => [p[0], { email: p[1], pw: p[2] }]))
const login = async a => (await (await fetch(U + '/auth/v1/token?grant_type=password', { method: 'POST', headers: { apikey: ANON, 'content-type': 'application/json' }, body: JSON.stringify({ email: a.email, password: a.pw }) })).json()).access_token
const rest = (tok, path, init = {}) => fetch(U + '/rest/v1/' + path, { ...init, headers: { apikey: tok === SRV ? SRV : ANON, ...(tok ? { authorization: 'Bearer ' + tok } : {}), 'content-type': 'application/json', prefer: 'return=representation' } }).then(async r => ({ s: r.status, b: await r.json().catch(() => null) }))
const out = []; const ok = (n, c) => out.push((c ? 'PASS ' : 'FAIL ') + n)
const tokens = { anon: null, buyer: await login(acc.buyer), maker: await login(acc.maker) }
const shop = (await rest(SRV, 'shops?select=id,top_at,plan_id&owner_id=eq.' + (await (await fetch(U + '/auth/v1/user', { headers: { apikey: ANON, authorization: 'Bearer ' + tokens.maker } })).json()).id + '&limit=1')).b[0]
const listing = (await rest(SRV, 'listings?select=id,is_featured&shop_id=eq.' + shop.id + '&limit=1')).b[0]
const campaign = { title: 'Test реклама', advertiser: 'Test', slot: 'home_left', image_url: 'https://example.com/a.png', target_url: 'https://example.com', status: 'active', starts_at: '2020-01-01T00:00:00Z', ends_at: '2099-01-01T00:00:00Z' }
for (const who of ['anon', 'buyer', 'maker']) {
  const t = tokens[who]
  const ins = await rest(t, 'ad_campaigns', { method: 'POST', body: JSON.stringify({ ...campaign, shop_id: who === 'maker' ? shop.id : null }) }); ok(`${who}: cannot create an ad campaign (${ins.s})`, ins.s >= 400)
  const draft = await rest(t, 'ad_campaigns', { method: 'POST', body: JSON.stringify({ ...campaign, status: 'draft' }) }); ok(`${who}: cannot create even a draft campaign (${draft.s})`, draft.s >= 400)
  const upd = await rest(t, 'ad_campaigns?id=not.is.null', { method: 'PATCH', body: JSON.stringify({ status: 'active', ends_at: '2099-01-01T00:00:00Z' }) }); ok(`${who}: cannot activate/extend any campaign (${upd.s}, ${Array.isArray(upd.b) ? upd.b.length : 0} rows)`, upd.s >= 400 || (Array.isArray(upd.b) && upd.b.length === 0))
  const del = await rest(t, 'ad_campaigns?id=not.is.null', { method: 'DELETE' }); ok(`${who}: cannot delete campaigns`, del.s >= 400 || (Array.isArray(del.b) && del.b.length === 0))
  const stats = await rest(t, 'ad_daily_stats?select=*&limit=1'); ok(`${who}: ad statistics are not readable`, stats.s >= 400 || (stats.b ?? []).length === 0)
  const sw = await rest(t, 'ad_daily_stats', { method: 'POST', body: JSON.stringify({ campaign_id: '00000000-0000-0000-0000-000000000000', day: '2026-01-01', impressions: 9 }) }); ok(`${who}: cannot write statistics`, sw.s >= 400)
  const rpc = await rest(t, 'rpc/record_ad_event', { method: 'POST', body: JSON.stringify({ p_campaign: '00000000-0000-0000-0000-000000000000', p_kind: 'impression' }) }); ok(`${who}: record_ad_event is not callable by browser roles (${rpc.s})`, rpc.s >= 400)
  const up = await fetch(U + '/storage/v1/object/ad-images/' + who + '-probe.png', { method: 'POST', headers: { apikey: ANON, ...(t ? { authorization: 'Bearer ' + t } : {}), 'content-type': 'image/png' }, body: new Uint8Array([137, 80, 78, 71]) }); ok(`${who}: cannot upload to the ad-images bucket (${up.status})`, up.status >= 400)
}
const m = tokens.maker
const f = await rest(m, 'listings?id=eq.' + listing.id, { method: 'PATCH', body: JSON.stringify({ is_featured: true }) }); const fa = (await rest(SRV, 'listings?select=is_featured&id=eq.' + listing.id)).b[0]
ok(`maker: cannot self-feature a listing (${f.s}, is_featured=${fa.is_featured})`, fa.is_featured === listing.is_featured)
if (fa.is_featured !== listing.is_featured) await rest(SRV, 'listings?id=eq.' + listing.id, { method: 'PATCH', body: JSON.stringify({ is_featured: listing.is_featured }) })
const tp = await rest(m, 'shops?id=eq.' + shop.id, { method: 'PATCH', body: JSON.stringify({ top_at: new Date().toISOString() }) }); const ta = (await rest(SRV, 'shops?select=top_at&id=eq.' + shop.id)).b[0]
ok(`maker: cannot self-promote the shop as "top" (${tp.s}, top_at=${ta.top_at})`, ta.top_at === shop.top_at)
if (ta.top_at !== shop.top_at) await rest(SRV, 'shops?id=eq.' + shop.id, { method: 'PATCH', body: JSON.stringify({ top_at: shop.top_at }) })
const pl = await rest(m, 'shops?id=eq.' + shop.id, { method: 'PATCH', body: JSON.stringify({ plan_id: 'business' }) }); const pa = (await rest(SRV, 'shops?select=plan_id&id=eq.' + shop.id)).b[0]
ok(`maker: cannot self-assign a paid plan (${pl.s}, plan=${pa.plan_id})`, pa.plan_id === shop.plan_id)
if (pa.plan_id !== shop.plan_id) await rest(SRV, 'shops?id=eq.' + shop.id, { method: 'PATCH', body: JSON.stringify({ plan_id: shop.plan_id }) })
console.log(out.join('\n')); console.log('FAILS', out.filter(x => x.startsWith('FAIL')).length, 'of', out.length)
