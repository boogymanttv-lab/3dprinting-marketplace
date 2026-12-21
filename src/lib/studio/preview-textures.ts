import type { Texture } from 'three'
import type { GLTFParser, GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'

// Decode embedded images sequentially and limit GPU texture size for the preview.
// The original GLB is never modified. The loader still assigns PBR maps and color spaces.
export function previewTextures(loader:GLTFLoader, makeTexture:(bitmap:ImageBitmap)=>Texture, maxSize:number) {
  const bitmaps=new Set<ImageBitmap>(), textures=new Set<Texture>()
  let closed=false, failed=false, queue=Promise.resolve()
  loader.register((parser:GLTFParser)=>{
    const sources=new Map<number,Promise<Texture>>()
    const internal=parser as unknown as {loadImageSource:(index:number)=>Promise<Texture>}
    internal.loadImageSource=(index:number)=>{
      let source=sources.get(index)
      if(!source){
        const job=queue.then(async()=>{
          if(closed)throw new Error('Preview closed')
          const image=parser.json.images[index] as {bufferView?:number;uri?:string;mimeType?:string}
          let blob:Blob
          if(image.bufferView!==undefined){
            const bytes=await parser.getDependency('bufferView',image.bufferView) as ArrayBuffer
            blob=new Blob([bytes],{type:image.mimeType})
          }else if(image.uri?.startsWith('data:image/')){
            blob=await (await fetch(image.uri)).blob()
          }else throw new Error('Unsupported image')
          let bitmap=await createImageBitmap(blob,{premultiplyAlpha:'none',colorSpaceConversion:'none'})
          if(closed){bitmap.close();throw new Error('Preview closed')}
          if(Math.max(bitmap.width,bitmap.height)>maxSize){
            const scale=maxSize/Math.max(bitmap.width,bitmap.height)
            try{
              const resized=await createImageBitmap(bitmap,{resizeWidth:Math.max(1,Math.round(bitmap.width*scale)),
                resizeHeight:Math.max(1,Math.round(bitmap.height*scale)),resizeQuality:'medium',
                premultiplyAlpha:'none',colorSpaceConversion:'none'})
              bitmap.close();bitmap=resized
            }catch(error){bitmap.close();throw error}
          }
          if(closed){bitmap.close();throw new Error('Preview closed')}
          bitmaps.add(bitmap)
          const texture=makeTexture(bitmap);texture.needsUpdate=true;textures.add(texture)
          return texture
        }).catch(error=>{failed=true;throw error})
        queue=job.then(()=>undefined,()=>undefined)
        source=job;sources.set(index,source)
      }
      return source.then(texture=>texture.clone())
    }
    return {name:'PRINTINGBG_preview_textures'}
  })
  return {
    hasFailed:()=>failed,
    dispose:()=>{closed=true;for(const texture of textures)texture.dispose();textures.clear()
      for(const bitmap of bitmaps)bitmap.close();bitmaps.clear()},
  }
}
