export const STUDIO_GLB_LIMIT=96*1024*1024
export const STUDIO_GLB_PART_BYTES=20*1024*1024
// Browser preview only. Original download and stored-part limits remain unchanged.
export const STUDIO_PREVIEW_LIMIT=256*1024*1024

// Reject external resources before handing an untrusted GLB to GLTFLoader.
export function validateGlb(buffer:ArrayBufferLike):void{
  const v=new DataView(buffer)
  if(buffer.byteLength<20||buffer.byteLength>STUDIO_PREVIEW_LIMIT||v.getUint32(0,true)!==0x46546c67||
    v.getUint32(4,true)!==2||v.getUint32(8,true)!==buffer.byteLength||v.getUint32(16,true)!==0x4e4f534a)throw new Error('Невалиден GLB файл.')
  const n=v.getUint32(12,true)
  if(n>buffer.byteLength-20)throw new Error('Невалиден GLB файл.')
  const json=JSON.parse(new TextDecoder().decode(new Uint8Array(buffer,20,n)).trim())
  const visit=(x:unknown):void=>{
    if(!x||typeof x!=='object')return
    for(const [k,value] of Object.entries(x)){
      if(k==='uri'&&typeof value==='string'&&!/^data:(image\/(png|jpeg|webp)|application\/octet-stream);base64,/i.test(value))throw new Error('Външни ресурси не са разрешени.')
      visit(value)
    }
  }
  visit(json)
}
