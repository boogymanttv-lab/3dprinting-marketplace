import sharp from 'sharp'

export const STUDIO_IMAGE_LIMIT=20*1024*1024
export async function validateStudioImage(bytes:Buffer,ext:string){
  if(bytes.length<16||bytes.length>STUDIO_IMAGE_LIMIT)throw new Error('Invalid image size')
  const format=ext==='jpg'?'jpeg':ext
  if(!['png','jpeg','webp'].includes(format))throw new Error('Invalid image format')
  const image=sharp(bytes,{limitInputPixels:40000000,failOn:'error'})
  const meta=await image.metadata()
  if(meta.format!==format||!meta.width||!meta.height||meta.width<32||meta.height<32||(meta.pages??1)>1)throw new Error('Invalid image dimensions')
  // Decode the entire image before accepting it, and bound the provider payload.
  const normalized=await image.rotate().resize({width:2048,height:2048,fit:'inside',withoutEnlargement:true})
    .toFormat(meta.hasAlpha?'png':'jpeg',meta.hasAlpha?{}:{quality:90}).toBuffer()
  if(normalized.length>5*1024*1024)throw new Error('Invalid normalized size')
  return {bytes:normalized,format:meta.hasAlpha?'png':'jpeg'}
}
