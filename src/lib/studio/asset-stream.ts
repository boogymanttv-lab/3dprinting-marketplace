import 'server-only'

export const STUDIO_ASSET_LIMIT=1024*1024*1024
// Bound both declared and chunked responses. Cancellation propagates to the upstream.
export function boundedAsset(response:Response):ReadableStream<Uint8Array>{
  const length=Number(response.headers.get('content-length')??0)
  if(!response.body||!Number.isSafeInteger(length)||length<0||length>STUDIO_ASSET_LIMIT)throw new Error('Invalid asset size')
  let bytes=0
  return response.body.pipeThrough(new TransformStream<Uint8Array,Uint8Array>({
    transform(chunk,controller){
      bytes+=chunk.byteLength
      if(bytes>STUDIO_ASSET_LIMIT)throw new Error('Asset too large')
      controller.enqueue(chunk)
    },
    flush(){if(length&&bytes!==length)throw new Error('Incomplete asset')},
  }))
}
