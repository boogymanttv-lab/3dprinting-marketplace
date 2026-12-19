'use client'

const CHUNK=6*1024*1024
const LIMIT=20*1024*1024
export async function uploadStudioImage(path:string,token:string,file:File,onProgress:(percent:number)=>void){
  if(file.size<16||file.size>LIMIT||!['image/png','image/jpeg','image/webp'].includes(file.type))throw new Error('Невалидно изображение.')
  const base=new URL(process.env.NEXT_PUBLIC_SUPABASE_URL??'')
  const ref=/^([a-z0-9]+)\.supabase\.co$/.exec(base.hostname)?.[1]
  if(!ref||base.protocol!=='https:')throw new Error('Качването не е конфигурирано.')
  const endpoint='https://'+ref+'.storage.supabase.co/storage/v1/upload/resumable'
  const headers={'Tus-Resumable':'1.0.0','x-signature':token}
  const metadata=Object.entries({bucketName:'request-files',objectName:path,contentType:file.type,cacheControl:'3600'})
    .map(([k,v])=>k+' '+btoa(v)).join(',')
  const created=await fetch(endpoint,{method:'POST',headers:{...headers,'Upload-Length':String(file.size),'Upload-Metadata':metadata},redirect:'error'})
  const location=created.headers.get('Location')
  if(!created.ok||!location)throw new Error('Качването не успя.')
  const url=new URL(location,endpoint)
  if(url.origin!==new URL(endpoint).origin||!url.pathname.startsWith('/storage/v1/upload/resumable/'))throw new Error('Невалидна връзка за качване.')
  let offset=0,failures=0
  while(offset<file.size){
    const chunk=file.slice(offset,Math.min(offset+CHUNK,file.size))
    try{
      const next=await new Promise<number>((resolve,reject)=>{
        const xhr=new XMLHttpRequest()
        xhr.open('PATCH',url.toString())
        for(const [k,v] of Object.entries({...headers,'Upload-Offset':String(offset),'Content-Type':'application/offset+octet-stream'}))xhr.setRequestHeader(k,v)
        xhr.upload.onprogress=e=>onProgress(Math.min(99,Math.floor((offset+e.loaded)/file.size*100)))
        xhr.onerror=()=>reject(new Error())
        xhr.onload=()=>{const n=Number(xhr.getResponseHeader('Upload-Offset'));if(xhr.status===204&&n>offset&&n<=file.size)resolve(n);else reject(new Error())}
        xhr.send(chunk)
      })
      offset=next;failures=0
    }catch{
      if(++failures>3)throw new Error('Качването прекъсна. Опитай отново.')
      await new Promise(resolve=>setTimeout(resolve,500*failures))
      const head=await fetch(url,{method:'HEAD',headers,redirect:'error'})
      const n=Number(head.headers.get('Upload-Offset'))
      if(!head.ok||!Number.isSafeInteger(n)||n<offset||n>file.size)throw new Error('Качването не може да продължи.')
      offset=n
    }
  }
  onProgress(100)
}
