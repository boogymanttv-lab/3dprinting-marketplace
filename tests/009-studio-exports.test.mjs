import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {createRequire} from 'node:module'
import vm from 'node:vm'
import ts from 'typescript'
import {unzipSync,strFromU8} from 'fflate'
const require=createRequire(import.meta.url)
async function load(path,extra={}){
  const source=await readFile(new URL('../'+path,import.meta.url),'utf8')
  const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText
  const mod={exports:{}}
  vm.runInNewContext(js,{module:mod,exports:mod.exports,require:n=>n==='server-only'?{}:require(n),
    Buffer,URL,TextEncoder,TextDecoder,Uint8Array,ReadableStream,TransformStream,Response,AbortSignal,...extra})
  return mod.exports
}
test('OBJ bundle includes rewritten material and textures, blocks untrusted assets',async()=>{
  const files={'/model.obj':'mtllib original.mtl\nv 0 0 0\nusemtl material\n',
    '/model.mtl':'newmtl material\nmap_Kd source.png\n','/base.png':'synthetic image'}
  const {objBundle,trustedAsset,rewriteMaterial}=await load('src/lib/studio/obj-bundle.ts',{
    fetch:async url=>new Response(files[new URL(url).pathname])})
  assert.throws(()=>trustedAsset('https://assets.meshy.ai.evil.invalid/a'))
  assert.throws(()=>rewriteMaterial('map_Kd missing.png',{}))
  const task={output:{model_urls:{obj:'https://assets.meshy.ai/model.obj',mtl:'https://assets.meshy.ai/model.mtl'},
    texture_urls:[{base_color:'https://assets.meshy.ai/base.png'}]}}
  const stream=await objBundle(task,new AbortController().signal)
  const zip=unzipSync(new Uint8Array(await new Response(stream).arrayBuffer()))
  assert.match(strFromU8(zip['model.obj']),/mtllib model.mtl/)
  assert.match(strFromU8(zip['model.mtl']),/map_Kd textures\/base_color.png/)
  assert.equal(strFromU8(zip['textures/base_color.png']),'synthetic image')
})
test('stream rejects invalid declared sizes and truncated responses',async()=>{
  const {boundedAsset,STUDIO_ASSET_LIMIT}=await load('src/lib/studio/asset-stream.ts')
  assert.throws(()=>boundedAsset(new Response('x',{headers:{'content-length':String(STUDIO_ASSET_LIMIT+1)}})))
  await assert.rejects(new Response(boundedAsset(new Response('x',{headers:{'content-length':'2'}}))).arrayBuffer())
  assert.equal(await new Response(boundedAsset(new Response('ok'))).text(),'ok')
})