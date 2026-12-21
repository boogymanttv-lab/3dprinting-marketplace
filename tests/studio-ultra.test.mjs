import test from 'node:test'
import assert from 'node:assert/strict'
import { validateGlb,STUDIO_PREVIEW_LIMIT,STUDIO_GLB_LIMIT } from '../src/lib/studio/glb.ts'

test('preview accepts large valid GLB independently of stored part limits',()=>{
  const size=100*1024*1024
  const buffer=new ArrayBuffer(size),v=new DataView(buffer)
  v.setUint32(0,0x46546c67,true);v.setUint32(4,2,true);v.setUint32(8,size,true)
  v.setUint32(12,4,true);v.setUint32(16,0x4e4f534a,true)
  new Uint8Array(buffer,20,4).set(new TextEncoder().encode('{}  '))
  v.setUint32(24,size-32,true);v.setUint32(28,0x004e4942,true)
  assert.ok(size>STUDIO_GLB_LIMIT&&size<STUDIO_PREVIEW_LIMIT)
  assert.doesNotThrow(()=>validateGlb(buffer))
  v.setUint32(8,size-1,true)
  assert.throws(()=>validateGlb(buffer))
})
