'use client'

const CHUNK=6*1024*1024
const LIMIT=20*1024*1024
function uploadError(status:number,body:string){
  if(status===401||status===403||/invalid compact jws|expired|signature/i.test(body))
    return new Error('Разрешението за качване е изтекло или невалидно. Опитай отново.')
  if(status===409||/already exists/i.test(body))
    return new Error('Файлът вече съществува. Опитай отново с ново качване.')
  if(status===413)return new Error('Изображението надвишава разрешения размер.')
  if(status===429||status>=500)return new Error('Хранилището е временно недостъпно. Опитай отново.')
  return new Error('Хранилището отхвърли качването. Опитай отново.')
}
export async function uploadStudioImage(path:string,token:string,file:File,onProgress:(percent:number)=>void){
  if(file.size<16||file.size>LIMIT||!['image/png','image/jpeg','image/webp'].includes(file.type))throw new Error('Невалидно изображение.')
  const base=new URL(process.env.NEXT_PUBLIC_SUPABASE_URL??'')
  const ref=/^([a-z0-9]+)\.supabase\.co$/.exec(base.hostname)?.[1]
  if(!ref||base.protocol!=='https:')throw new Error('Качването не е конфигурирано.')
  // Supabase's signed-token TUS endpoint is distinct from the bearer-token endpoint.
  const endpoint='https://'+ref+'.storage.supabase.co/storage/v1/upload/resumable/sign'
  const headers={'Tus-Resumable':'1.0.0','x-signature':token}
  const metadata=Object.entries({bucketName:'request-files',objectName:path,contentType:file.type,cacheControl:'3600'})
    .map(([k,v])=>k+' '+btoa(v)).join(',')
  let created:Response
  try{
    created=await fetch(endpoint,{method:'POST',headers:{...headers,'Upload-Length':String(file.size),'Upload-Metadata':metadata},redirect:'error',signal:AbortSignal.timeout(20000)})
  }catch{throw new Error('Няма връзка с хранилището. Опитай отново.')}
  if(!created.ok)throw uploadError(created.status,await created.text().catch(()=>''))
  const location=created.headers.get('Location')
  if(!location)throw new Error('Хранилището не върна връзка за качване. Опитай отново.')
  const url=new URL(location,endpoint)
  if(url.origin!==new URL(endpoint).origin||!url.pathname.startsWith('/storage/v1/upload/resumable/sign/'))throw new Error('Невалидна връзка за качване.')
  let offset=0,failures=0
  while(offset<file.size){
    const chunk=file.slice(offset,Math.min(offset+CHUNK,file.size))
    try{
      const next=await new Promise<number>((resolve,reject)=>{
        const xhr=new XMLHttpRequest()
        xhr.open('PATCH',url.toString())
        xhr.timeout=90000
        for(const [k,v] of Object.entries({...headers,'Upload-Offset':String(offset),'Content-Type':'application/offset+octet-stream'}))xhr.setRequestHeader(k,v)
        xhr.upload.onprogress=e=>onProgress(Math.min(99,Math.floor((offset+e.loaded)/file.size*100)))
        xhr.onerror=()=>reject(new Error())
        xhr.ontimeout=()=>reject(new Error('Качването прекъсна. Опитай отново.'))
        xhr.onabort=()=>reject(new Error('Качването прекъсна.'))
        xhr.onload=()=>{const n=Number(xhr.getResponseHeader('Upload-Offset'));if(xhr.status===204&&Number.isSafeInteger(n)&&n===offset+chunk.size)resolve(n);else reject(uploadError(xhr.status,xhr.responseText))}
        xhr.send(chunk)
      })
      offset=next;failures=0
    }catch(error){
      if(++failures>3)throw new Error('Качването прекъсна. Опитай отново.')
      await new Promise(resolve=>setTimeout(resolve,500*failures))
      const head=await fetch(url,{method:'HEAD',headers,redirect:'error',signal:AbortSignal.timeout(15000)}).catch(()=>null)
      const raw=head?.headers.get('Upload-Offset')
      const n=raw==null?NaN:Number(raw)
      if(head?.status===404||head?.status===410||head?.status===401||head?.status===403)
        throw new Error('Сесията за качване е изтекла. Опитай отново.')
      if(!head?.ok||!Number.isSafeInteger(n)||n<offset||n>file.size){
        if(failures>=3)throw error instanceof Error?error:new Error('Качването не може да продължи.')
        continue
      }
      offset=n
    }
  }
  onProgress(100)
}
