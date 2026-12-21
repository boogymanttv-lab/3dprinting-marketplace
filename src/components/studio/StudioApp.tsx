'use client'
import { useCallback,useEffect,useRef,useState } from 'react'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import Image from 'next/image'
import { Box, Layers3, Type, ImagePlus, Sparkles, History, CreditCard, ShieldCheck, SlidersHorizontal, FileBox, ArrowRight, MoreHorizontal, X } from 'lucide-react'
import HolographicStage from './HolographicStage'
import StudioViewportEmpty from './StudioViewportEmpty'
import StudioDownloadMenu from './StudioDownloadMenu'
import { STUDIO_GLB_LIMIT,STUDIO_GLB_PART_BYTES,STUDIO_PREVIEW_LIMIT } from '@/lib/studio/glb'
import { uploadStudioImage } from '@/lib/studio/resumable-upload'
import { STUDIO_PROMPT_LIMIT,validStudioPrompt } from '@/lib/studio/prompt'
type Tier={id:string;label:string;price:number|null;resolution:string;texture:boolean;textureResolution:string|null;pbr:boolean}
type Purchase={id:string;project:string;label:string;price:number;state:string;refund:string|null;operation:string|null;created:string}
const MeshViewer=dynamic(()=>import('./MeshViewer'),{ssr:false,loading:()=> <HolographicStage title="Зареждаме GLB модела"/>})
const LegacyViewer=dynamic(()=>import('./StudioViewer'),{ssr:false})
type Project={id:string;title:string;description:string;mode:string;ext:string|null;state:string}
type Generation={id:string;project:string;state:string;status:string|null;progress:number|null;files:string[];sizes:Record<string,number>;partial:boolean;created:string;stage:string;recoverable:boolean;expiresAt?:number|null;tier?:string|null}
type Config={privilege?:{remaining:number|null;expires:string|null;tiers:string[]}|null;canGenerateDirect:boolean;tiers:Tier[];purchases:Purchase[];generations:Generation[]}
const field='w-full rounded-xl border border-line bg-white px-3 py-3 text-sm focus:border-gold focus:outline-none focus:ring-2 focus:ring-gold/20'
const btn='inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-line bg-white px-4 py-2 text-sm font-medium hover:border-gold hover:text-gold disabled:opacity-50'
const primary='inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-gold px-4 py-3 text-sm font-semibold text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50'
async function json(url:string,init?:RequestInit){
  const r=await fetch(url,{...init,cache:'no-store'}), d=await r.json().catch(()=>({}))
  if(!r.ok)throw new Error(d.error??'Действието не успя.')
  return d
}
async function imageJson(url:string,init?:RequestInit){
  try{return await json(url,{...init,signal:AbortSignal.timeout(75000)})}
  catch(error){
    if(error instanceof Error&&(error.name==='TimeoutError'||error.name==='AbortError'||error instanceof TypeError))
      throw new Error('Връзката прекъсна. Провери историята, преди да опиташ отново.')
    throw error
  }
}
const post=(body:object):RequestInit=>({method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
const stageLabels:Record<string,string>={queued:'Изчаква старт',generating:'Генерираме модела',preparing:'Подготвяме файловете',saving:'Запазваме модела',retry:'Временно затруднение при получаване на файловете',expired:'Срокът за изтегляне е изтекъл',ready:'Готов модел',failed:'Неуспешно'}
async function resultUrl(file:{url?:string;parts?:string[];bytes?:number},signal?:AbortSignal){
  if(file.url)return file.url
  const bytes=file.bytes??0
  if(!file.parts||bytes<=STUDIO_GLB_PART_BYTES||bytes>STUDIO_GLB_LIMIT||file.parts.length!==Math.ceil(bytes/STUDIO_GLB_PART_BYTES))throw new Error('Файлът е недостъпен.')
  const blobs:Blob[]=[]
  for(const [index,url] of file.parts.entries()){
    const response=await fetch(url,{signal,credentials:'omit',referrerPolicy:'no-referrer'})
    const expected=Math.min(STUDIO_GLB_PART_BYTES,bytes-index*STUDIO_GLB_PART_BYTES)
    if(!response.ok||Number(response.headers.get('content-length')??expected)!==expected)throw new Error('Файлът е недостъпен.')
    const blob=await response.blob()
    if(blob.size!==expected)throw new Error('Файлът е непълен.')
    blobs.push(blob)
  }
  return URL.createObjectURL(new Blob(blobs,{type:'model/gltf-binary'}))
}
export default function StudioApp(){
  const [config,setConfig]=useState<Config|null>(null),[projects,setProjects]=useState<Project[]>([])
  const [mode,setMode]=useState<'text'|'image'>('text'),[prompt,setPrompt]=useState(''),[file,setFile]=useState<File|null>(null)
  const [imageUrl,setImageUrl]=useState(''),[tier,setTier]=useState('standard'),[uploadProgress,setUploadProgress]=useState<number|null>(null),[dragging,setDragging]=useState(false)
  const fileInput=useRef<HTMLInputElement>(null)
  const [consent,setConsent]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState('')
  const [imageStage,setImageStage]=useState('')
  const [selectedId,setSelected]=useState<string|null|undefined>(undefined),[legacy,setLegacy]=useState<File|null>(null)
  const [signedIn,setSignedIn]=useState(false),[legacyLink,setLegacyLink]=useState('')
  const purchaseId=config&&typeof window!=='undefined'?new URLSearchParams(window.location.search).get('purchase'):null
  const selected=selectedId===undefined?(config?.purchases.find(p=>p.id===purchaseId)?.operation??null):selectedId
  const [previewRevision,setPreviewRevision]=useState(0)
  const [pollError,setPollError]=useState<{id:string;revision:number;text:string}|null>(null)
  const navigation=useRef(0)
  function selectGeneration(id:string|null){
    navigation.current++
    setSelected(id);setLegacy(null);setLegacyLink('')
    try{if(id)sessionStorage.setItem('studio-preview',id);else sessionStorage.removeItem('studio-preview')}catch{/* optional restore */}
  }
  const [now,setNow]=useState(()=>Date.now())
  useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),60000);return()=>clearInterval(timer)},[])
  const pending=useRef<{project:string;key:string}|null>(null)
  const analysis=useCallback(()=>{},[])
  const imageObjectUrl=useRef('')
  const refresh=useCallback(async()=>{
    try{
      const [c,p]=await Promise.all([json('/api/studio/generations'),json('/api/studio/projects')])
      setConfig(c);setProjects(p.projects);setSignedIn(true);if(c.tiers.length)setTier(t=>c.tiers.some((x:Tier)=>x.id===t)?t:c.tiers[0].id)
    }catch{setSignedIn(false)}
  },[])
  useEffect(()=>{
    let active=true
    Promise.all([json('/api/studio/generations'),json('/api/studio/projects')]).then(([c,p])=>{
      if(!active)return
      setConfig(c);setProjects(p.projects);setSignedIn(true)
      if(!new URLSearchParams(window.location.search).has('purchase')){
        let saved:string|null=null
        try{saved=sessionStorage.getItem('studio-preview')}catch{/* optional restore */}
        const initial=(c.generations as Generation[]).find(g=>g.id===saved)?saved:
          (c.generations as Generation[]).find(g=>['running','reserved'].includes(g.state)||g.recoverable)?.id??null
        setSelected(current=>current===undefined?initial:current)
        if(initial)try{sessionStorage.setItem('studio-preview',initial)}catch{/* optional restore */}
      }
      if(c.tiers.length)setTier(t=>c.tiers.some((x:Tier)=>x.id===t)?t:c.tiers[0].id)
    }).catch(()=>{if(active)setSignedIn(false)})
    return()=>{active=false}
  },[])
  useEffect(()=>()=>{if(imageObjectUrl.current)URL.revokeObjectURL(imageObjectUrl.current)},[])
  useEffect(()=>{
    const id=new URLSearchParams(window.location.search).get('purchase')
    if(!id||!config)return
    const p=config.purchases.find(x=>x.id===id)
    if(p?.operation)return
    if(p&&['checkout_pending','paid','dispatching'].includes(p.state)){
      const timer=setTimeout(()=>void refresh(),8000);return()=>clearTimeout(timer)
    }
  },[config,refresh])
  function changed(){pending.current=null;setMessage('');setConsent(false)}
  function choose(f?:File){
    if(!f)return
    if(!['image/png','image/jpeg','image/webp'].includes(f.type)||f.size<16||f.size>20*1024*1024){
      setMessage('Избери PNG, JPEG или WebP до 20 MB.');return
    }
    if(imageObjectUrl.current)URL.revokeObjectURL(imageObjectUrl.current)
    imageObjectUrl.current=URL.createObjectURL(f);setImageUrl(imageObjectUrl.current)
    changed();setFile(f)
  }
  async function createProject(){
    const ext=file?(file.type==='image/jpeg'?'jpg':file.type==='image/png'?'png':'webp'):null
    const request=mode==='image'?imageJson:json
    if(mode==='image')setImageStage('Създаваме проект')
    const p=await request('/api/studio/projects',post({title:mode==='text'?prompt.trim().slice(0,80):file?.name.slice(0,100),
      description:mode==='text'?prompt:'',mode,settings:{},ext:mode==='image'?ext:null,bytes:mode==='image'?file?.size:0}))
    if(mode==='image'&&file){
      setImageStage('Качваме изображението')
      setUploadProgress(0)
      try{await uploadStudioImage(p.path,p.token,file,setUploadProgress)}finally{setUploadProgress(null)}
      setImageStage('Потвърждаваме изображението')
      await request('/api/studio/projects/'+p.id,{method:'POST'})
    }
    return p.id as string
  }
  async function generate(){
    if(!config?.tiers.some(t=>t.id===tier)||!consent||busy||
      (mode==='text'?!validStudioPrompt(prompt):!file))return
    setBusy(true);setMessage('')
    try{
      if(!pending.current)pending.current={project:await createProject(),key:crypto.randomUUID()}
      if(mode==='image')setImageStage(config.canGenerateDirect?'Подготвяме заявката за генерация':'Подготвяме плащането')
      const request=mode==='image'?imageJson:json
      if(config.canGenerateDirect){
        const g=await request('/api/studio/admin-generate',post({projectId:pending.current.project,requestKey:pending.current.key,tier,externalConsent:true}))
        pending.current=null;selectGeneration(g.id);void refresh()
      }else{
        const g=await request('/api/studio/checkout',post({projectId:pending.current.project,requestKey:pending.current.key,tier,externalConsent:true}))
        window.location.assign(g.url)
      }
    }catch(e){setMessage((e as Error).message);void refresh()}finally{setBusy(false);setImageStage('')}
  }
  useEffect(()=>{
    if(!selected)return
    const controller=new AbortController()
    let timer:ReturnType<typeof setTimeout>|undefined
    let failures=0, preparingSince=0
    const schedule=()=>{timer=setTimeout(()=>void tick(),8000)}
    async function tick(){
      try{
        const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(65000)])
        const {generation:g}=await json('/api/studio/generations/'+selected,{signal}) as {generation:Generation}
        if(controller.signal.aborted)return
        if(!g||g.id!==selected)throw new Error('Invalid generation')
        failures=0
        setConfig(c=>c?{...c,generations:c.generations.some(x=>x.id===g.id)?
          c.generations.map(x=>x.id===g.id?g:x):[g,...c.generations]}:c)
        if(g.stage==='expired'||(g.state==='succeeded'&&g.files.includes('glb')))return
        if(g.status==='SUCCEEDED'||g.progress===100||g.recoverable){
          preparingSince ||= Date.now()
          if(Date.now()-preparingSince>=300000){
            setPollError({id:g.id,revision:previewRevision,text:'Файловете временно са недостъпни. Провери отново съществуващия резултат.'})
            return
          }
        }
        if(g.state==='running'||g.state==='reserved'||g.recoverable)schedule()
      }catch{
        if(controller.signal.aborted)return
        if(++failures<3)schedule()
        else if(selected)setPollError({id:selected,revision:previewRevision,text:'Статусът временно е недостъпен.'})
      }
    }
    void tick()
    return()=>{controller.abort();if(timer)clearTimeout(timer)}
  },[selected,previewRevision])
  const previewCache=useRef<{id:string|null;buffer:ArrayBuffer}|null>(null)
  useEffect(()=>{previewCache.current=null;return()=>{previewCache.current=null}},[selected])
  const loadPreview=useCallback(async(signal:AbortSignal)=>{
    if(previewCache.current?.id===selected)return previewCache.current.buffer
    const file=await json('/api/studio/generations/'+selected+'/file?name=glb',{signal})
    const url=await resultUrl(file,signal)
    try{
      const response=await fetch(url,{signal,credentials:url.startsWith('/api/studio/')?'same-origin':'omit',referrerPolicy:'no-referrer'})
      const declared=Number(response.headers.get('content-length')??0)
      if(!response.ok||!Number.isSafeInteger(declared)||declared<0||declared>STUDIO_PREVIEW_LIMIT)throw new Error('GLB unavailable')
      const reader=response.body?.getReader()
      if(!reader)throw new Error('GLB unavailable')
      const chunks:Uint8Array<ArrayBuffer>[]=[]
      const target=declared?new Uint8Array(declared):null
      let size=0
      try{
        while(true){
          const {done,value}=await reader.read()
          if(done)break
          if(size+value.byteLength>(declared||STUDIO_PREVIEW_LIMIT)){void reader.cancel();throw new Error('GLB too large')}
          if(target)target.set(value,size)
          else chunks.push(value)
          size+=value.byteLength
        }
      }finally{reader.releaseLock()}
      if(declared&&size!==declared)throw new Error('Incomplete GLB')
      const buffer=target?target.buffer:await new Blob(chunks).arrayBuffer()
      if(!signal.aborted)previewCache.current={id:selected,buffer}
      return buffer
    }finally{if(url.startsWith('blob:'))URL.revokeObjectURL(url)}
  },[selected])
  async function download(id:string,name:string){
    try{const f=await json('/api/studio/generations/'+id+'/file?download=1&name='+encodeURIComponent(name));const url=await resultUrl(f);const a=document.createElement('a');a.href=url;a.download=f.filename??('model.'+name);a.rel='noopener';a.click();if(url.startsWith('blob:'))setTimeout(()=>URL.revokeObjectURL(url),60000)}
    catch{setMessage('Файлът е недостъпен.')}
  }
  async function cancel(id:string){
    if(!confirm('Да отменя ли чакащата задача? Започналите задачи не могат да се отменят.'))return
    try{await json('/api/studio/generations/'+id,post({action:'cancel'}));await refresh();setPreviewRevision(n=>n+1)}
    catch(e){setMessage((e as Error).message)}
  }
  async function remove(project:string){
    if(!confirm('Да премахна ли проекта и генерираните файлове? Свързаните производствени файлове се запазват.'))return
    try{const d=await json('/api/studio/projects',{method:'DELETE',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:project})})
      selectGeneration(null);setMessage(d.cleanupPending?'Проектът е премахнат. Почистването на файловете изисква проверка.':'Проектът е премахнат.');await refresh()}
    catch(e){setMessage((e as Error).message)}
  }
  async function openLegacy(p:Project){
    selectGeneration(null)
    const request=navigation.current
    try{
      const f=await json('/api/studio/projects/'+p.id+'/file')
      if(navigation.current!==request)return
      setLegacyLink(f.url)
      if(['stl','obj','3mf'].includes(f.ext)){
        const res=await fetch(f.url);if(!res.ok)throw Error()
        const blob=await res.blob()
        if(navigation.current===request)setLegacy(new File([blob],p.id+'.'+f.ext))
      }
    }catch{setMessage('Запазеният файл е недостъпен.')}
  }
  const chosen=config?.generations.find(g=>g.id===selected)
  const canPreview=chosen?.stage!=='expired'&&chosen?.state==='succeeded'&&chosen.files.includes('glb')
  const previewError=pollError?.id===selected&&pollError?.revision===previewRevision?pollError.text:null
  const missingPreview=chosen?.state==='succeeded'&&chosen.stage!=='expired'&&!chosen.recoverable&&!canPreview
  const stage=chosen?.progress===100&&chosen.stage==='generating'?'preparing':chosen?.stage
  const status=missingPreview?'Няма GLB файл за интерактивен преглед.':previewError??(stage?stageLabels[stage]:'Изчакваме задача')
  const preparing=stage==='preparing'||stage==='saving'||stage==='retry'
  const enabled=Boolean(config?.tiers.some(t=>t.id===tier))
  const price=config?.tiers.find(t=>t.id===tier)?.price
  const money=(c:number)=>new Intl.NumberFormat('bg-BG',{style:'currency',currency:'EUR'}).format(c/100)
  return <div className="studio-container mx-auto max-w-[1440px] space-y-6 px-4 py-8 text-ink sm:px-6 lg:py-12">
    <header className="rounded-3xl border border-[#ded4f4] bg-gradient-to-br from-[#f6f1ff] via-white to-[#ede5ff] px-6 py-8 sm:px-9"><span className="inline-flex items-center gap-2 rounded-full bg-white px-3 py-1 text-xs font-semibold tracking-wide text-gold"><Sparkles size={14}/> AI WORKSPACE</span><h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">3DPrintingBG AI Studio</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-muted sm:text-base">Създавай 3D модели от описание или изображение, разглеждай ги интерактивно и управлявай генерациите си.</p></header>
    <div className="studio-workspace grid min-w-0 items-start gap-5 ">
      <section className="min-w-0 space-y-5 rounded-2xl border border-line bg-white p-4 shadow-sm sm:p-5">
        <div className="flex items-center gap-2"><SlidersHorizontal size={19} className="text-gold"/><h2 className="text-xl font-semibold">Настройки</h2></div>
        <div className="grid grid-cols-2 gap-2 rounded-xl bg-subtle p-1">{(['text','image'] as const).map(m=><button type="button" key={m} aria-pressed={mode===m} className={'flex min-h-11 items-center justify-center gap-2 rounded-lg px-2 text-sm font-medium '+(mode===m?'bg-white text-gold shadow-sm':'text-muted hover:text-ink')}
          onClick={()=>{changed();setMode(m)}}>{m==='text'?<Type size={17}/>:<ImagePlus size={17}/>} {m==='text'?'Текст към 3D':'Изображение към 3D'}</button>)}</div>
        {mode==='text'?<label className="block space-y-2 text-sm font-medium">Описание<textarea className={field} rows={5} aria-invalid={prompt.length>STUDIO_PROMPT_LIMIT} placeholder="Опиши формата и детайлите на модела…" value={prompt}
          onChange={e=>{changed();setPrompt(e.target.value)}} />
          <span className={prompt.length>STUDIO_PROMPT_LIMIT?'block text-red-700':'block text-muted'} aria-live="polite">
            {prompt.length} / {STUDIO_PROMPT_LIMIT} символа{prompt.length>STUDIO_PROMPT_LIMIT?' · Съкрати описанието, за да продължиш.':''}</span></label>:
          <div className={'space-y-3 rounded-xl border-2 border-dashed p-4 '+(dragging?'border-gold bg-[#f7f2ff]':'border-line')}
            onDragOver={e=>{e.preventDefault();setDragging(true)}} onDragLeave={()=>setDragging(false)}
            onDrop={e=>{e.preventDefault();setDragging(false);choose(e.dataTransfer.files[0])}}>
            <p className="text-sm font-medium">Изображение · PNG, JPEG, WebP до 20 MB</p>
            <p className="text-xs text-muted">Плъзни файл тук или го избери от устройството.</p>
            <input ref={fileInput} type="file" className="sr-only" accept="image/png,image/jpeg,image/webp" onChange={e=>{choose(e.target.files?.[0]);e.target.value=''}}/>
            <button type="button" className={btn} onClick={()=>fileInput.current?.click()}>{file?'Замени изображението':'Избери изображение'}</button>
            {file&&<p className="truncate text-xs text-muted">{file.name}</p>}
            {imageUrl&&<Image unoptimized width={400} height={192} src={imageUrl} alt="Преглед на избраното изображение" className="max-h-48 w-full object-contain"/>}
            {uploadProgress!==null&&<div role="status"><progress className="w-full accent-[#6332ce]" max={100} value={uploadProgress}/> {uploadProgress}%</div>}
          </div>}
        <fieldset className="space-y-2"><legend className="mb-2 text-sm font-semibold">Качество</legend>
          {config?.tiers.length?config.tiers.map(t=><div key={t.id} className={'rounded-xl border p-3 '+(tier===t.id?'border-gold bg-[#f7f2ff]':'border-line')}>
            <label className="flex cursor-pointer items-center gap-3">
              <input type="radio" name="studio-tier" className="accent-[#6332ce]" checked={tier===t.id} onChange={()=>{changed();setTier(t.id)}}/>
              <span className="flex-1 text-sm font-medium">{t.label}</span>{t.price!==null&&<span className="text-sm text-muted">{money(t.price)}</span>}
            </label>
            {tier===t.id&&<div className="mt-3 space-y-1 border-t border-line pt-3 text-xs leading-5 text-muted">
              <p>Геометричен детайл: {t.resolution}</p>
              <p>Текстури: {t.texture?'Да · '+t.textureResolution:'Не'} · PBR: {t.pbr?'Да':'Не'}</p>
              <p>{t.texture?'Подходящо за визуализации с материали.':'Подходящо за преглед на формата.'}</p>
            </div>}
          </div>):<p className="rounded-xl bg-subtle p-3 text-sm text-muted">Няма налични тарифи за генериране.</p>}
        </fieldset>
        <p className="text-sm text-muted">Готовите 3D модели са достъпни за преглед и изтегляне до 72 часа след генерирането. Изтеглете и запазете файловете си преди изтичането на срока.</p>
        <div className="space-y-3 rounded-xl bg-subtle p-3"><p className="flex items-center gap-2 text-sm font-medium"><ShieldCheck size={17} className="text-gold"/> Обработка на съдържанието</p><p className="text-xs leading-5 text-muted">Описанието или изображението се изпраща до външен доставчик за 3D обработка. Не включвай лични или поверителни данни. Използвай само съдържание, за което имаш права. Външният доставчик може да използва съдържанието за подобряване на услугата.</p>
        <label className="flex gap-2 text-sm"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/> Съгласен съм с външната обработка и имам необходимите права върху съдържанието.</label></div>
        {config?.canGenerateDirect&&<p className="text-sm text-muted">{config.privilege?"Предоставено право · Оставащи генерации "+(config.privilege.remaining??"неограничени")+(config.privilege.expires?" · До "+new Date(config.privilege.expires).toLocaleDateString("bg-BG"):""):"Административна генерация без плащане."}</p>}
        {config?.privilege&&<p className="text-sm text-muted">Разрешени тарифи: {config.privilege.tiers.join(', ')} · Без плащане с предоставеното право</p>}
          {!config?.canGenerateDirect&&price!=null&&<p className="text-sm font-medium">Крайна цена {money(price)}</p>}
        {!enabled&&<p className="text-sm text-muted">Генерирането е изключено или не е конфигурирано за този режим.</p>}
        <button type="button" className={primary+' w-full'} disabled={!signedIn||!enabled||!consent||busy||(mode==='text'?!validStudioPrompt(prompt):!file)} onClick={()=>void generate()}>{config?.canGenerateDirect?<Sparkles size={17}/>:<CreditCard size={17}/>} {busy?(imageStage||'Подготовка…'):config?.canGenerateDirect?'Генерирай модел':'Продължи към плащане'} {!config?.canGenerateDirect&&<ArrowRight size={16}/>}</button>
        {!signedIn&&<Link className={btn} href="/login?redirectTo=/studio">Вход</Link>}
    <section className="min-w-0 space-y-3 rounded-xl border border-line p-3"><h2 className="flex items-center gap-2 text-base font-semibold"><History size={20} className="text-gold"/> История на генерациите</h2>
      {!config?.generations.length&&<p className="text-sm text-muted">Няма достъпни генерации.</p>}
      {config?.generations.map(g=>{
        const project=projects.find(p=>p.id===g.project)
        const expired=g.stage==='expired'
        const remaining=g.expiresAt?Math.max(0,Math.ceil((g.expiresAt-now)/3600000)):null
        const quality=({standard:'Standard',premium:'Premium',ultra:'Ultra'} as Record<string,string>)[g.tier??'']
        return <article key={g.id} className="min-w-0 space-y-3 rounded-xl border border-line bg-white p-3 text-sm shadow-sm">
          <div className="flex min-w-0 items-start gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-[#f0e9ff] text-[#6332ce]"><Box size={20}/></span>
            <div className="min-w-0 flex-1">
              <h3 className="line-clamp-2 break-words font-semibold leading-5" title={project?.title}>{project?.title??'Проект'}</h3>
              <p className="mt-1 text-xs text-muted">{quality??'Качество не е записано'}</p>
            </div>
            {['succeeded','failed'].includes(g.state)&&<details className="shrink-0">
              <summary aria-label="Още действия" className="grid size-11 cursor-pointer list-none place-items-center rounded-lg border border-line"><MoreHorizontal size={19}/></summary>
              <button type="button" className="mt-1 min-h-11 rounded-lg border border-line px-2 text-xs text-red-700" onClick={()=>void remove(g.project)}>Изтрий проект</button>
            </details>}
          </div>
          <div className="space-y-1">
            <p className="text-xs text-muted">{new Date(g.created).toLocaleString('bg-BG',{timeZone:'Europe/Sofia'})}</p>
            <p className="font-medium">{expired?'Срокът за изтегляне е изтекъл':stageLabels[g.stage]??'Обработка'}</p>
            {!expired&&remaining!==null&&<p className="text-xs text-muted">Временни файлове: до {remaining} ч.</p>}
          </div>
          <div className="flex min-w-0 flex-wrap items-start gap-2">
            <button type="button" className={btn} disabled={expired||g.state==='failed'} onClick={()=>{if(selected!==g.id)selectGeneration(g.id)}}>Преглед</button>
          {!expired&&<StudioDownloadMenu files={g.files} sizes={g.sizes} onDownload={f=>void download(g.id,f)}/>}
          </div>
          <details className="min-w-0"><summary className="cursor-pointer text-xs text-muted">Оригинално описание</summary><p className="mt-2 whitespace-pre-wrap break-words text-sm">{project?.description||'Няма текстово описание.'}</p></details>
        </article>
      })}
    </section>
      </section>
      <section className="min-w-0 space-y-3 rounded-xl border border-line p-4"><h2 className="flex items-center gap-2 text-xl font-semibold"><Box size={20} className="text-gold"/> 3D визуализатор</h2>
        {canPreview?<MeshViewer key={selected} loadPreview={loadPreview}/>:legacy?<LegacyViewer file={legacy} onAnalysis={analysis}/>:selected?
          <HolographicStage title={status} progress={chosen?.stage==='generating'&&stage==='generating'?chosen.progress:null}
            detail={preparing&&!previewError&&chosen?.status==='SUCCEEDED'?'Генерацията приключи успешно.':undefined}
            quiet={Boolean(previewError||missingPreview||stage==='failed'||stage==='expired')}
            onRetry={previewError?()=>setPreviewRevision(n=>n+1):undefined}/>:<StudioViewportEmpty/>}
        {chosen?.expiresAt&&chosen.stage!=='expired'&&<p className="text-xs text-muted">Временни файлове до {new Date(chosen.expiresAt).toLocaleString('bg-BG',{timeZone:'Europe/Sofia'})}</p>}
        {chosen?.stage!=='expired'&&chosen&&<StudioDownloadMenu files={chosen.files} sizes={chosen.sizes} onDownload={f=>void download(chosen.id,f)}/>}
        {selected&&<button type="button" className={btn} onClick={()=>selectGeneration(null)}><X size={16}/> Затвори модела</button>}
        {chosen?.partial&&<p className="text-xs text-muted">Част от файловете надвишават лимита за съхранение и са недостъпни.</p>}
        {chosen?.state==='running'&&chosen.status==='PENDING'&&<button className={btn} onClick={()=>void cancel(chosen.id)}>Отмени чакаща задача</button>}
        {legacyLink&&<a className="text-sm underline" href={legacyLink} target="_blank" rel="noopener noreferrer">Отвори запазения файл</a>}
        <p className="text-xs text-muted">AI моделите изискват проверка на геометрията и пригодността за печат.</p>
      </section>
    </div>
    {message&&<p role="status" className="rounded-lg bg-subtle p-3 text-sm">{message}</p>}
    <section className="space-y-4 rounded-2xl border border-line bg-white p-5 shadow-sm"><h2 className="flex items-center gap-2 text-xl font-semibold"><Layers3 size={20} className="text-gold"/> История на покупките</h2>
      {!config?.purchases.length&&<p className="text-sm text-muted">Няма покупки.</p>}
      {config?.purchases.map(p=><article key={p.id} className="rounded-lg border border-line p-3 text-sm">
        {p.label} · {money(p.price)} · {({checkout_pending:'Очаква плащане',expired:'Изтекло',paid:'Платено',dispatching:'Подготовка',running:'Генериране',fulfilled:'Готово',failed:'Неуспешно',review:'Проверка',refund_pending:'Възстановяване',refunded:'Възстановено'} as Record<string,string>)[p.state]??'Проверка'}
        {p.state==='checkout_pending'&&<button className={btn} onClick={async()=>{if(confirm('Да прекратя ли плащането?')){try{await json('/api/studio/checkout/'+p.id,{method:'POST'});await refresh()}catch(e){setMessage((e as Error).message)}}}}>Прекрати</button>}
        {p.refund&&<span> · Възстановяване {p.refund==='succeeded'?'завършено':'в обработка'}</span>}
      </article>)}
    </section>
    <details className="space-y-2 border-t border-line pt-4"><summary className="cursor-pointer font-medium">Предишни запазени файлове</summary>
      {projects.filter(p=>p.ext&&!config?.generations.some(g=>g.project===p.id)).map(p=><div key={p.id} className="flex flex-wrap gap-2 py-1">
        <button className={btn} onClick={()=>void openLegacy(p)}><FileBox size={16}/> {p.title} · {p.ext}</button>
      </div>)}
    </details>
  </div>
}
