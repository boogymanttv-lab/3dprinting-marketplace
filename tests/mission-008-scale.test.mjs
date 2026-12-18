import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import ts from 'typescript'
import { PGlite } from '@electric-sql/pglite'
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm'

async function loadTs(path) {
  const source = await readFile(new URL(path, import.meta.url), 'utf8')
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText
  return import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'))
}
test('search expands known Bulgarian and English terms and ranks exact matches', async () => {
  const { searchTerms, relevance, rankHits } = await loadTs('../src/lib/public-search.ts')
  assert.ok(searchTerms('петг').includes('petg'))
  assert.ok(searchTerms('petgg').includes('петг'))
  assert.ok(searchTerms('a%,or(foo)').every(t => /^[\p{L}\p{N}]+$/u.test(t)))
  assert.ok(relevance('PLA', ['pla'], 'pla') > relevance('PLA filament', ['pla'], 'pla'))
  assert.equal(rankHits([{id:'1',label:'PLA',kind:'listing',href:'/a'},{id:'1',label:'PLA',kind:'listing',href:'/a'}],['pla'],'pla').length,1)
})
test('directory pagination rejects invalid input and preserves filters', async () => {
  const { directoryPage, directoryUrl } = await loadTs('../src/lib/pagination.ts')
  assert.equal(directoryPage(undefined),1)
  for (const v of ['0','-1','1e3',['2'], '10000']) assert.equal(directoryPage(v),null)
  assert.equal(directoryUrl('/stores',{type:'makers',page:'9'},2),'/stores?type=makers&page=2')
})
test('additive SQL restricts metrics and fuzzy search to service role', async () => {
  const db = new PGlite({ extensions: { pg_trgm } })
  try {
    await db.exec(`
      create extension pg_trgm;
      create role anon; create role authenticated; create role service_role;
      create schema storage; create table storage.objects(bucket_id text,name text,metadata jsonb);
      create table public.shops(id uuid primary key,name text,slug text,city text,is_active boolean,rating numeric,logo_url text,banner_url text);
      create table public.listings(id uuid primary key,shop_id uuid,title text,material text,images text[],is_active boolean,is_request_order boolean,created_at timestamptz);
      create table public.categories(id uuid primary key,name text,slug text);
      create table public.requests(id uuid primary key,status text,created_at timestamptz,image_url text);
      create table public.ad_campaigns(image_url text);
      set "printingbg.supabase_project_ref"='gyzjiwuaczfjrkztwjzm';
    `)
    const sql = await readFile(new URL('../supabase/production/008-01-scale-observability.sql', import.meta.url),'utf8')
    await db.exec(sql)
    const {rows:[r]} = await db.query("select has_function_privilege('anon','public.scale_resource_summary()','execute') anon, has_function_privilege('authenticated','public.scale_search_fuzzy(text,integer)','execute') auth, has_function_privilege('service_role','public.scale_resource_summary()','execute') service")
    assert.equal(r.anon,false); assert.equal(r.auth,false); assert.equal(r.service,true)
    await db.exec(`insert into public.shops values ('00000000-0000-0000-0000-000000000001','Print Studio','print-studio','Sofia',true,1,null,null);
      insert into public.listings values ('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001','PLA printing','pla',array['https://example/a.jpg'],true,false,now());
      insert into storage.objects values ('listing-images','a.jpg','{"size":12}'),('listing-images','unused.jpg','{"size":8}');`)
    const hits = await db.query("select * from public.scale_search_fuzzy('Print Studo',8)")
    assert.ok(hits.rows.some(r=>r.kind==='store'))
    const summary = await db.query('select public.scale_resource_summary() as s')
    assert.equal(summary.rows[0].s.public_unlinked_candidates,1)
    assert.equal(summary.rows[0].s.buckets[0].bytes,20)
  } finally { await db.close() }
})
