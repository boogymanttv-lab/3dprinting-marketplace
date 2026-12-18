import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import { PGlite } from '@electric-sql/pglite'

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8')
function load(p) {
  const out = ts.transpileModule(read(p), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
  const exports = {}
  runInNewContext(out, { exports, URL })
  return exports
}
test('campaign renderer escapes text and allows only safe links and first-party public images', () => {
  const { renderCampaignBody } = load('src/lib/marketing-content.ts')
  const html = renderCampaignBody('## Новини\n**Важно**\n- едно\n- две\n[Виж](https://example.com/)\n[Лошо](javascript:alert)\n<script>alert(1)</script>\n![Снимка](https://project.supabase.co/storage/v1/object/public/ad-images/a.png)\n![Чуждо](https://evil.example/x.png)', 'https://project.supabase.co')
  assert.match(html, /<h3>Новини<\/h3>/)
  assert.match(html, /<strong>Важно<\/strong>/)
  assert.match(html, /<ul><li>едно<\/li><li>две<\/li><\/ul>/)
  assert.match(html, /href="https:\/\/example.com\//)
  assert.match(html, /&lt;script&gt;/)
  assert.match(html, /<img .*project.supabase.co/)
  assert.doesNotMatch(html, /href="javascript:|<script>|<img [^>]*evil.example/)
  assert.doesNotMatch(renderCampaignBody('![x](https://project.supabase.co/storage/v1/object/public/ad-images/a.png?token=secret)', 'https://project.supabase.co'), /<img/)
})
test('notification feed uses the authenticated owner view, with no direct owner filter on shops', () => {
  const feed = read('src/lib/notifications.ts')
  assert.match(feed, /from\('my_shop'\)\.select\('id'\)\.maybeSingle\(\)/)
  assert.doesNotMatch(feed, /from\('shops'\)\.select\('id'\)\.eq\('owner_id'/)
})
test('campaign SQL: consent, claims, deduplication, event history and permissions', async () => {
  const db = new PGlite()
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role bypassrls;
      create table public.profiles(id uuid primary key,email text,is_deactivated boolean);
      create table public.shops(owner_id uuid);
      create table public.consent_records(subject_id uuid,purpose text,decision text,created_at timestamptz default now());
      create table public.email_provider_events(provider_message_id text,event_type text);
      create function public.marketing_opted_in(p uuid) returns boolean language sql stable as $$
        select coalesce((select decision='granted' from public.consent_records where subject_id=p and purpose='marketing_email' order by created_at desc limit 1),false)
      $$;
      create function public.marketing_recipients() returns table(user_id uuid,email text) language sql stable as $$
        select id,email from public.profiles where not coalesce(is_deactivated,false) and public.marketing_opted_in(id)
      $$;`)
    await db.exec(read('supabase/production/006-02-marketing-campaigns.sql'))
    const q = async (sql, params = []) => (await db.query(sql, params)).rows
    const one = '11111111-1111-4111-8111-111111111111', two = '22222222-2222-4222-8222-222222222222'
    await q('insert into profiles values ($1,$2,false),($3,$4,false)', [one,'one@example.test',two,'two@example.test'])
    await q("insert into consent_records(subject_id,purpose,decision) values ($1,'marketing_email','granted'),($2,'marketing_email','granted')",[one,two])
    await q('insert into shops values ($1)',[one])
    assert.equal((await q("select marketing_campaign_audience('sellers') as a"))[0].a.length,1)
    assert.equal((await q("select marketing_campaign_audience('buyers') as a"))[0].a.length,1)
    const save = "select marketing_campaign_save($1,null,$2,'Subject','Body','all',true,$3::uuid[]) as id"
    const args = ['33333333-3333-4333-8333-333333333333',one,[one,two]]
    const id = (await q(save,args))[0].id
    assert.equal((await q(save,args))[0].id,id)
    const claims = await q('select * from marketing_campaign_claim(10)')
    assert.equal(claims.length,2)
    assert.equal((await q('select * from marketing_campaign_claim(10)')).length,0)
    const a=claims.find(x=>x.user_id===one), b=claims.find(x=>x.user_id===two)
    assert.equal((await q('select marketing_campaign_address($1,$2) as x',[a.id,a.lease_token]))[0].x,'one@example.test')
    await q("insert into consent_records(subject_id,purpose,decision,created_at) values ($1,'marketing_email','withdrawn',now()+interval '1 second')",[two])
    assert.equal((await q('select marketing_campaign_address($1,$2) as x',[b.id,b.lease_token]))[0].x,null)
    assert.equal((await q('select marketing_campaign_start($1,$2) as x',[a.id,a.lease_token]))[0].x,true)
    await q("select marketing_campaign_finish($1,$2,'sent','fixture-provider',null,false)",[a.id,a.lease_token])
    await q("select marketing_campaign_finish($1,$2,'skipped',null,null,false)",[b.id,b.lease_token])
    await q("insert into email_provider_events values ('fixture-provider','email.delivered')")
    const stats=(await q('select * from marketing_campaign_history()'))[0].stats
    assert.equal(stats.sent,1); assert.equal(stats.delivered,1); assert.equal(stats.skipped,1); assert.equal(stats.unsubscribed,1)
    await q('set role authenticated')
    await assert.rejects(q('select * from marketing_campaign_history()'))
    await assert.rejects(q('select * from marketing_campaigns'))
  } finally { await db.close() }
})
