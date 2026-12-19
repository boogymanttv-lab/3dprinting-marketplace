import 'server-only'
import { Zip, ZipPassThrough } from 'fflate'
import type { ProviderTask } from './providers'

const MAX_ASSET = 1024 * 1024 * 1024
export function trustedAsset(raw: string): URL {
  const url = new URL(raw)
  if (url.origin !== 'https://assets.meshy.ai' || url.username || url.password) throw new Error('Untrusted asset')
  return url
}
async function asset(raw: string, signal: AbortSignal) {
  const response = await fetch(trustedAsset(raw), { redirect:'error', cache:'no-store', signal })
  if (!response.ok || !response.body || Number(response.headers.get('content-length') ?? 0) > MAX_ASSET) throw new Error('Unavailable asset')
  return response
}
// Rewrite the material references to filenames generated locally. Unknown texture references fail closed.
export function rewriteMaterial(text: string, textures: Record<string,string>): string {
  const types: Record<string,string> = { map_kd:'base_color', map_pr:'roughness', map_pm:'metallic', map_bump:'normal', bump:'normal', norm:'normal', map_ke:'emission', map_orm:'metallic_roughness' }
  return text.split(/\r?\n/).map(line => {
    const match = /^\s*(map_[a-z0-9_]+|bump|norm)\s+/i.exec(line)
    if (!match) return line
    const name = types[match[1].toLowerCase()], file = name && textures[name]
    if (!file) throw new Error('Incomplete material')
    return match[1] + ' ' + file
  }).join('\n')
}
export async function objBundle(task: ProviderTask, signal: AbortSignal): Promise<ReadableStream<Uint8Array>> {
  const urls = task.output?.model_urls, sets = task.output?.texture_urls ?? []
  if (!urls?.obj || !urls.mtl || sets.length > 1) throw new Error('Incomplete OBJ bundle')
  const objUrl=urls.obj
  const textures: Record<string,string> = {}, assets: Array<[string,string]> = []
  for (const [kind,raw] of Object.entries(sets[0] ?? {})) {
    if (!raw || !['base_color','metallic','roughness','normal','metallic_roughness','emission'].includes(kind)) continue
    const ext = /\.(png|jpe?g|webp)$/i.exec(trustedAsset(raw).pathname)?.[1]?.toLowerCase()
    if (!ext) throw new Error('Invalid texture')
    const name = 'textures/' + kind + '.' + ext
    textures[kind] = name; assets.push([name,raw])
  }
  const materialResponse = await asset(urls.mtl, signal)
  const reader = materialResponse.body!.getReader(), parts: Uint8Array[] = []
  let length = 0
  try {
    while (true) { const v = await reader.read(); if (v.done) break
      length += v.value.length; if (length > 1024*1024) throw new Error('Material too large'); parts.push(v.value) }
  } finally { await reader.cancel().catch(()=>{}) }
  const material = rewriteMaterial(Buffer.concat(parts).toString('utf8'), textures)
  const encoder = new TextEncoder()
  async function* chunks() {
    const queue: Uint8Array[] = []
    let failure: Error | undefined
    const zip = new Zip((error,data) => { if(error) failure=error; if(data.length) queue.push(data) })
    const drain = function*() { if(failure) throw failure; while(queue.length) yield queue.shift()! }
    const add = (name:string) => { const entry = new ZipPassThrough(name); zip.add(entry); return entry }
    const obj = add('model.obj'), response = await asset(objUrl, signal), r = response.body!.getReader()
    const decoder = new TextDecoder()
    let carry='', total=0
    obj.push(encoder.encode('mtllib model.mtl\n')); yield* drain()
    try {
      while (true) {
        const part = await r.read(); if(part.done) break
        total += part.value.length; if(total > MAX_ASSET) throw new Error('Asset too large')
        carry += decoder.decode(part.value,{stream:true})
        const last = carry.lastIndexOf('\n')
        if(last < 0) { if(carry.length > 1024*1024) throw new Error('Invalid OBJ line'); continue }
        const complete = carry.slice(0,last+1).replace(/^\s*mtllib[^\r\n]*\r?\n/gim,'')
        carry=carry.slice(last+1); obj.push(encoder.encode(complete)); yield* drain()
      }
      carry += decoder.decode()
      if(carry.length > 1024*1024) throw new Error('Invalid OBJ line')
      obj.push(encoder.encode(carry.replace(/^\s*mtllib[^\r\n]*/gim,'')+'\n'),true); yield* drain()
    } finally { await r.cancel().catch(()=>{}) }
    const m=add('model.mtl');m.push(encoder.encode(material),true);yield* drain()
    for(const [name,raw] of assets) {
      const entry=add(name), response=await asset(raw,signal), r=response.body!.getReader()
      let bytes=0
      try { while(true) { const part=await r.read();if(part.done)break
        bytes+=part.value.length;if(bytes>MAX_ASSET)throw new Error('Texture too large')
        entry.push(part.value);yield* drain() }
        entry.push(new Uint8Array(),true);yield* drain()
      } finally { await r.cancel().catch(()=>{}) }
    }
    zip.end();yield* drain()
  }
  const iterator = chunks()
  return new ReadableStream({
    async pull(controller) { try { const next=await iterator.next(); if(next.done)controller.close();else controller.enqueue(next.value) } catch(e) { controller.error(e) } },
    async cancel() { await iterator.return(undefined) },
  })
}