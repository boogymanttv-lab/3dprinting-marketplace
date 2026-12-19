import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { randomBytes } from 'node:crypto'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import { PGlite } from '@electric-sql/pglite'
import sharp from 'sharp'
import ts from 'typescript'

function loadValidation() {
  const file = new URL('../src/lib/listing-image-validation.ts', import.meta.url)
  const { outputText } = ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  })
  const exports = {}
  runInNewContext(outputText, { exports, require: createRequire(file) })
  return exports
}

test('validates actual image bytes, including an original larger than the Vercel body limit', async () => {
  const { validateListingImage } = loadValidation()
  for (const [format, mime] of [['jpeg', 'image/jpeg'], ['png', 'image/png'], ['webp', 'image/webp']]) {
    const data = await sharp({ create: { width: 64, height: 48, channels: 3, background: '#634290' } }).toFormat(format).toBuffer()
    assert.equal((await validateListingImage(data))?.mime, mime)
    assert.equal(await validateListingImage(data.subarray(0, Math.floor(data.length * .7))), null)
  }
  const tiny = await sharp({ create: { width: 2, height: 2, channels: 3, background: 'white' } }).jpeg().toBuffer()
  assert.equal(await validateListingImage(tiny), null)
  assert.equal(await validateListingImage(Buffer.from('<svg width="64" height="64"/>')), null)
  const large = await sharp(randomBytes(2700 * 2700 * 3), { raw: { width: 2700, height: 2700, channels: 3 } }).png().toBuffer()
  assert.ok(large.length > 20 * 1024 * 1024 && large.length < 50_000_000)
  assert.equal((await validateListingImage(large))?.mime, 'image/png')
})

test('publication and cleanup enforce validation, ownership and legacy preservation', async () => {
  const db = new PGlite()
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create schema storage;
      create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
      create table storage.objects(id uuid,bucket_id text,name text);
      alter table storage.objects enable row level security;
      create function storage.foldername(text) returns text[] language sql immutable as $$ select (string_to_array($1,'/'))[1:array_length(string_to_array($1,'/'),1)-1] $$;
      create schema auth;
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid',true),'')::uuid $$;
      create table public.requests(id uuid primary key,buyer_id uuid,image_url text,status text);
      create table public.request_offers(id uuid primary key,request_id uuid,shop_id uuid,status text);
      create table public.listings(id uuid primary key default gen_random_uuid(),shop_id uuid not null,images text[],is_request_order boolean default false);
    `)
    await db.exec(readFileSync(new URL('../supabase/production/012-01-validated-listing-uploads.sql', import.meta.url), 'utf8'))
    const shop = '00000000-0000-0000-0000-000000000001'
    const owner = '00000000-0000-0000-0000-000000000002'
    const other = '00000000-0000-0000-0000-000000000003'
    await db.query("insert into public.listing_image_uploads(owner_id,shop_id,mime,expected_bytes,state,public_url,sha256) values ($1,$2,'image/png',100,'ready','https://example.test/validated',repeat('a',64))", [owner, shop])
    const { rows: [upload] } = await db.query('select id from public.listing_image_uploads')
    await assert.rejects(db.query("insert into public.listings(shop_id,images) values ($1,array['https://example.test/unvalidated'])", [shop]))
    await assert.rejects(db.query("insert into public.listings(shop_id,images) values ($1,array['https://example.test/validated'])", [other]))
    await db.query("insert into public.listings(shop_id,images) values ($1,array['https://example.test/validated'])", [shop])
    assert.equal((await db.query('select public.abandon_listing_image_upload($1,$2) ok', [upload.id, owner])).rows[0].ok, false)
    await db.query("insert into public.listings(shop_id,images) values ($1,array[]::text[])", [shop])
    await db.exec("alter table public.listings disable trigger check_validated_listing_images; insert into public.listings(shop_id,images) values ('00000000-0000-0000-0000-000000000001',array['legacy']); alter table public.listings enable trigger check_validated_listing_images; update public.listings set images=images || array[]::text[] where images=array['legacy'];")
    assert.equal((await db.query('select public.abandon_listing_image_upload($1,$2) ok', [upload.id, other])).rows[0].ok, false)
    await db.exec("delete from public.listings where images=array['https://example.test/validated']")
    assert.equal((await db.query('select public.abandon_listing_image_upload($1,$2) ok', [upload.id, owner])).rows[0].ok, true)
    await assert.rejects(db.query("insert into public.listings(shop_id,images) values ($1,array['https://example.test/validated'])", [shop]))
    await db.exec(`
      insert into public.requests values ('00000000-0000-0000-0000-000000000004','${owner}','legacy-request-image','open');
      insert into public.request_offers values ('00000000-0000-0000-0000-000000000005','00000000-0000-0000-0000-000000000004','${shop}','pending');
      select set_config('test.uid','${owner}',false);
      insert into public.listings(shop_id,images,is_request_order) values ('${shop}',array['legacy-request-image'],true);
      grant insert on public.listings to authenticated;
    `)
    await db.exec('set role authenticated')
    await assert.rejects(db.query("insert into public.listings(shop_id,images,is_request_order) values ($1,array['legacy-request-image'],true)", [shop]))
    await assert.rejects(db.query('select * from public.listing_image_uploads'))
    await assert.rejects(db.query('select public.abandon_listing_image_upload($1,$2)', [upload.id, owner]))
  } finally { await db.close() }
})

test('accidental map indices cannot shrink images to one or two pixels', async () => {
  const file = new URL('../src/lib/image-compress.ts', import.meta.url)
  const { outputText } = ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  })
  const dimensions = []
  class ImageMock {
    width = 1080
    height = 1920
    set src(_) { queueMicrotask(() => this.onload()) }
  }
  const exports = {}
  runInNewContext(outputText, { exports, Image: ImageMock, File, URL: { createObjectURL: () => 'blob:test', revokeObjectURL() {} },
    document: { createElement: () => ({ width: 0, height: 0, getContext: () => ({ drawImage() {} }),
      toBlob(callback) { dimensions.push([this.width, this.height]); callback(new Blob(['x'], { type: 'image/jpeg' })) } }) },
    Blob, queueMicrotask,
  })
  const files = Array.from({ length: 3 }, () => new File(['original bytes'], 'photo.jpg', { type: 'image/jpeg' }))
  await Promise.all(files.map(exports.compressImage))
  assert.deepEqual(dimensions, [[1080, 1920], [1080, 1920], [1080, 1920]])
})