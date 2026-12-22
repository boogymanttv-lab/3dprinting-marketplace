'use client'
import { useCallback,useEffect,useRef,useState } from 'react'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import Image from 'next/image'
import { Box, Layers3, Type, ImagePlus, Sparkles, History, CreditCard, FileBox, MoreHorizontal, X, Zap, Clock, Download, Heart, Pencil, Eye, ChevronDown } from 'lucide-react'
import HolographicStage from './HolographicStage'
import StudioViewportEmpty from './StudioViewportEmpty'
import StudioDownloadMenu from './StudioDownloadMenu'
import { STUDIO_GLB_LIMIT,STUDIO_GLB_PART_BYTES,STUDIO_PREVIEW_LIMIT } from '@/lib/studio/glb'
import { uploadStudioImage } from '@/lib/studio/resumable-upload'
import { STUDIO_PROMPT_LIMIT,validStudioPrompt } from '@/lib/studio/prompt'
import styles from './studio-workspace.module.css'
import { failureCopy,type StudioFailure } from '@/lib/studio/errors'
import type { ViewerInfo } from './MeshViewer'
type Tier={id:string;label:string;price:number|null;resolution:string;texture:boolean;textureResolution:string|null;pbr:boolean}
type Purchase={id:string;project:string;label:string;price:number;state:string;refund:string|null;operation:string|null;created:string}
const MeshViewer=dynamic(()=>import('./MeshViewer'),{ssr:false,loading:()=> <HolographicStage title="Зареждаме GLB модела"/>})
const LegacyViewer=dynamic(()=>import('./StudioViewer'),{ssr:false})
type Project={id:string;title:string;description:string;mode:string;ext:string|null;state:string}
type Generation={id:string;project:string;state:string;status:string|null;progress:number|null;files:string[];sizes:Record<string,number>;partial:boolean;created:string;stage:string;recoverable:boolean;expiresAt?:number|null;tier?:string|null;title?:string|null;mode?:string|null;favorite?:boolean;geometry?:string|null;textureResolution?:string|null;pbr?:boolean;finishedAt?:number|null;failure?:StudioFailure|null;finance?:string[]}
type Config={privilege?:{remaining:number|null;expires:string|null;tiers:string[]}|null;canGenerateDirect:boolean;tiers:Tier[];purchases:Purchase[];generations:Generation[]}
function HistoryThumbnail({id,local,ready}:{id:string;local?:string;ready:boolean}){
  const [failed,setFailed]=useState(false)
  if(!ready||failed&&!local)return <Box size={22}/>
  return <Image unoptimized loading="lazy" width={52} height={52}
    src={local??'/api/studio/generations/'+id+'/thumbnail'} alt=""
    onError={()=>setFailed(true)} className="size-full rounded-lg object-cover"/>
}
const field='w-full rounded-xl border border-line bg-white px-3 py-3 text-sm focus:border-gold focus:outline-none focus:ring-2 focus:ring-gold/20'
const btn='inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-line bg-white px-4 py-2 text-sm font-medium hover:border-gold hover:text-gold disabled:opacity-50'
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
  const [mobilePanel,setMobilePanel]=useState<'create'|'model'|'history'>('create')
  const [historyFilter,setHistoryFilter]=useState<'all'|'text'|'image'|'favorite'>('all')
  const [viewerInfo,setViewerInfo]=useState<ViewerInfo|null>(null)
  const [thumbs,setThumbs]=useState<Record<string,string>>({})
  const [moreHistory,setMoreHistory]=useState(true),[loadingHistory,setLoadingHistory]=useState(false)
  const [selectedId,setSelected]=useState<string|null|undefined>(undefined),[legacy,setLegacy]=useState<File|null>(null)
  const [signedIn,setSignedIn]=useState(false),[legacyLink,setLegacyLink]=useState('')
  const purchaseId=config&&typeof window!=='undefined'?new URLSearchParams(window.location.search).get('purchase'):null
  const selected=selectedId===undefined?(config?.purchases.find(p=>p.id===purchaseId)?.operation??null):selectedId
  const [previewRevision,setPreviewRevision]=useState(0)
  const [pollError,setPollError]=useState<{id:string;revision:number;text:string}|null>(null)
  const navigation=useRef(0)
  function selectGeneration(id:string|null){
    navigation.current++
    setViewerInfo(null)
    if(id)setMobilePanel('model')
    setSelected(id);setLegacy(null);setLegacyLink('')
    try{if(id)sessionStorage.setItem('studio-preview',id);else sessionStorage.removeItem('studio-preview')}catch{/* optional restore */}
  }
  const onViewerInfo=useCallback((info:ViewerInfo)=>{
    setViewerInfo(info)
    if(selected&&info.views.iso)setThumbs(t=>({...t,[selected]:info.views.iso!}))
  },[selected])
  async function updateHistory(g:Generation,patch:{title?:string;favorite?:boolean}){
    try{
      await json('/api/studio/projects/'+g.project,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(patch)})
      setConfig(c=>c?{...c,generations:c.generations.map(x=>x.project===g.project?{...x,...('title' in patch?{title:patch.title}:{}),...('favorite' in patch?{favorite:patch.favorite}:{})}:x)}:c)
      setMessage('')
    }catch{setMessage('Промяната не е запазена. Опитай отново.')}
  }
  async function loadMore(){
    const last=config?.generations.at(-1)
    if(!last||loadingHistory)return
    setLoadingHistory(true)
    try{
      const d=await json('/api/studio/generations?history=1&before='+encodeURIComponent(last.created))
      setConfig(c=>c?{...c,generations:[...c.generations,...(d.generations as Generation[]).filter(g=>!c.generations.some(x=>x.id===g.id))]}:c)
      setMoreHistory(Boolean(d.next))
    }catch{setMessage('Историята временно е недостъпна.')}finally{setLoadingHistory(false)}
  }
  const [collapsed,setCollapsed]=useState({create:false,history:false})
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
  async function editFailed(g:Generation){
    try{
      const p=await json('/api/studio/projects/'+g.project)
      if(p.mode==='text'){
        setMode('text');setPrompt(p.description??'');changed()
      }else if(p.mode==='image'){
        const f=await json('/api/studio/projects/'+g.project+'/file')
        const r=await fetch(f.url,{referrerPolicy:'no-referrer'})
        if(!r.ok||Number(r.headers.get('content-length')??0)>20*1024*1024)throw Error()
        const blob=await r.blob()
        if(blob.size>20*1024*1024)throw Error()
        const ext=p.ext==='jpg'?'jpeg':p.ext
        choose(new File([blob],p.title+'.'+p.ext,{type:'image/'+ext}))
        setMode('image')
      }else throw Error()
      selectGeneration(null);setMobilePanel('create')
    }catch{setMessage('Входните данни временно не са достъпни за редактиране.')}
  }
  const chosen=config?.generations.find(g=>g.id===selected)
  const canPreview=chosen?.stage!=='expired'&&chosen?.state==='succeeded'&&chosen.files.includes('glb')
  const previewError=pollError?.id===selected&&pollError?.revision===previewRevision?pollError.text:null
  const missingPreview=chosen?.state==='succeeded'&&chosen.stage!=='expired'&&!chosen.recoverable&&!canPreview
  const stage=chosen?.progress===100&&chosen.stage==='generating'?'preparing':chosen?.stage
  const status=missingPreview?'Няма GLB файл за интерактивен преглед.':previewError??(stage?stageLabels[stage]:'Изчакваме задача')
  const preparing=stage==='preparing'||stage==='saving'||stage==='retry'
  const enabled=Boolean(config?.tiers.some(t=>t.id===tier))
  const money=(c:number)=>new Intl.NumberFormat('bg-BG',{style:'currency',currency:'EUR'}).format(c/100)
  const mobileClass=(panel:'create'|'model'|'history')=>mobilePanel===panel?'':' '+styles.mobileHidden
  const filtered=(config?.generations??[]).filter(g=>historyFilter==='all'||(historyFilter==='favorite'?g.favorite:g.mode===historyFilter))
  return <div className={styles.workspace}>
    <header className={styles.banner}>
      <svg className={styles.bannerArt} viewBox="0 0 360 70" preserveAspectRatio="none" aria-hidden="true">
        {Array.from({length:14},(_,i)=><path key={i} d={'M '+(i*9)+' 70 Q '+(125+i*3)+' '+(i*4-18)+' '+(230+i*9)+' 70'} fill="none" stroke="#a56afa" strokeWidth=".7"/>)}
        {Array.from({length:8},(_,i)=><path key={i} d={'M 0 '+(48+i*4)+' Q 140 '+(i*6-10)+' 360 '+(48+i*4)} fill="none" stroke="#a56afa" strokeWidth=".6"/>)}
      </svg>
      <h1 aria-label="3DPrintingBG AI Studio" className="flex shrink-0 items-center gap-2 text-xl font-bold sm:text-2xl"><Sparkles className="text-gold" size={23}/> 3D Studio</h1>
      <p className="hidden max-w-xs text-xs text-muted md:block">Създавай и разглеждай професионални 3D модели от текст или изображение.</p>
      <div className="ml-auto flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted">
        <span className="flex items-center gap-1"><Zap size={15} className="text-gold"/> Ориентир до 2 минути</span>
        <span className="hidden items-center gap-1 sm:flex"><Layers3 size={15} className="text-gold"/> 2K · 4K · 8K</span>
        <span className="hidden items-center gap-1 lg:flex"><Clock size={15} className="text-gold"/> Файлове до 72 ч.</span>
      </div>
    </header>
    <div className={styles.mobileNav+' '+styles.tabs}>
      {(['create','model','history'] as const).map(p=><button type="button" key={p} className={styles.tab+(mobilePanel===p?' '+styles.active:'')} onClick={()=>setMobilePanel(p)}>{({create:'Създаване',model:'Модел',history:'История'})[p]}</button>)}
    </div>
    <div className={styles.grid}>
      <section className={styles.panel+' '+styles.side+mobileClass('create')}>
        <button type="button" className={styles.tabletToggle} aria-expanded={!collapsed.create} onClick={()=>setCollapsed(c=>({...c,create:!c.create}))}>Настройки <ChevronDown size={15}/></button>
        <div className={styles.scroll+' space-y-3 '+(collapsed.create?styles.tabletCollapsed:'')}>
          <div className={styles.tabs}>
            {(['text','image'] as const).map(m=><button type="button" key={m} aria-pressed={mode===m} className={styles.tab+(mode===m?' '+styles.active:'')} onClick={()=>{changed();setMode(m)}}>{m==='text'?<Type size={15} className="mx-auto mb-1"/>:<ImagePlus size={15} className="mx-auto mb-1"/>}{m==='text'?'Текст към 3D':'Изображение към 3D'}</button>)}
          </div>
          {mode==='text'?<label className="block space-y-1 text-xs font-medium">Описание
            <textarea className={field} rows={5} value={prompt} aria-invalid={prompt.length>STUDIO_PROMPT_LIMIT} placeholder="Опиши желания модел…" onChange={e=>{changed();setPrompt(e.target.value)}}/>
            <span className={prompt.length>STUDIO_PROMPT_LIMIT?'block text-red-400':'block text-muted'}>{prompt.length} / {STUDIO_PROMPT_LIMIT} символа{prompt.length>STUDIO_PROMPT_LIMIT?' · Съкрати текста.':''}</span>
          </label>:<div className="space-y-2">
            <p className="text-xs font-semibold">Качи изображение</p>
            <div className={styles.card+' space-y-2 border-dashed text-center '+(dragging?styles.selected:'')} onDragOver={e=>{e.preventDefault();setDragging(true)}} onDragLeave={()=>setDragging(false)} onDrop={e=>{e.preventDefault();setDragging(false);choose(e.dataTransfer.files[0])}}>
              <ImagePlus className="mx-auto text-gold" size={22}/><p className="text-xs">Плъзни изображение тук</p>
              <input ref={fileInput} type="file" className="sr-only" accept="image/png,image/jpeg,image/webp" onChange={e=>{choose(e.target.files?.[0]);e.target.value=''}}/>
              <button type="button" className={btn} onClick={()=>fileInput.current?.click()}>{file?'Замени файл':'Избери файл'}</button>
              <p className="text-[11px] text-muted">PNG, JPEG, WebP · до 20 MiB</p>
              {uploadProgress!==null&&<div role="status"><progress className="w-full" max={100} value={uploadProgress}/> {uploadProgress}%</div>}
            </div>
            {file&&<div className={styles.card+' flex items-center gap-2'}>
              {imageUrl&&<Image unoptimized width={44} height={44} src={imageUrl} alt="Преглед" className="size-11 rounded object-cover"/>}
              <div className="min-w-0 flex-1 text-xs"><p className="truncate">{file.name}</p><p className="text-muted">{(file.size/1048576).toFixed(2)} MiB</p></div>
              <button type="button" aria-label="Премахни изображението" onClick={()=>{if(imageObjectUrl.current)URL.revokeObjectURL(imageObjectUrl.current);imageObjectUrl.current='';setImageUrl('');setFile(null);changed()}}><X size={16}/></button>
            </div>}
          </div>}
          <fieldset className="space-y-2"><legend className="mb-2 text-xs font-semibold">Качество на генерацията</legend>
            {config?.tiers.length?config.tiers.map(t=><label key={t.id} className={styles.card+' flex cursor-pointer items-start gap-2 '+(tier===t.id?styles.selected:'')}>
              <input type="radio" name="studio-tier" className="mt-1" checked={tier===t.id} onChange={()=>{changed();setTier(t.id)}}/>
              <span className="min-w-0 flex-1"><span className="flex justify-between gap-2 text-sm font-semibold"><span>{t.label}</span><span>{config.canGenerateDirect?money(0):t.price!==null?money(t.price):'—'}</span></span>
                <span className="block text-[11px] text-muted">{t.resolution} геометрия · {t.texture?t.textureResolution+' текстури':'Без текстури'}{t.pbr?' · PBR':''}</span></span>
            </label>):<p className="text-xs text-muted">Няма налични тарифи за генериране.</p>}
          </fieldset>
          {config?.canGenerateDirect&&<p className="text-xs text-gold">{config.privilege?'Привилегия · Остават '+(config.privilege.remaining??'неограничени')+' генерации':'Административно право'}</p>}
          <label className="flex items-start gap-2 text-xs leading-5 text-muted"><input className="mt-1" type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/> Съгласен съм с външната обработка и имам правата върху съдържанието.</label>
          <details className="text-xs text-muted"><summary className="cursor-pointer">За обработката</summary>Описанието или изображението се изпраща до външен доставчик, който може да го използва за подобряване на услугата. Не включвай поверителни данни.</details>
        </div>
        <div className={styles.stickyAction+' '+(collapsed.create?styles.tabletCollapsed:'')}>
          <button type="button" className={styles.primary} disabled={!signedIn||!enabled||!consent||busy||(mode==='text'?!validStudioPrompt(prompt):!file)} onClick={()=>void generate()}>
            {config?.canGenerateDirect?<Sparkles size={17}/>:<CreditCard size={17}/>} {busy?(imageStage||'Подготовка…'):config?.canGenerateDirect?'Генерирай модел':'Продължи към плащане'}
          </button>
          {!signedIn&&<Link className={btn+' mt-2 w-full'} href="/login?redirectTo=/studio">Вход</Link>}
        </div>
      </section>
      <section className={styles.panel+' '+styles.center+mobileClass('model')}>
        {chosen?.state==='failed'&&!chosen.recoverable&&!canPreview?<div className={styles.failurePanel} role="status">
          <h2>{failureCopy[chosen.failure??'unknown'].title}</h2>
          <p>{failureCopy[chosen.failure??'unknown'].description}</p>
          {['content','copyright','public_person','inappropriate'].includes(chosen.failure??'')&&
            <p>Моля, прегледайте въведеното описание или изображение и направете необходимите промени. Ако смятате, че отказът е неправилен, <Link href="/help">свържете се с нашата поддръжка</Link>.</p>}
          {chosen.finance?.map(text=><p key={text}>{text}</p>)}
          <button type="button" className={btn} onClick={()=>void editFailed(chosen)}>{chosen.mode==='image'?'Замени изображението':'Редактирай описанието'}</button>
        </div>:canPreview?<MeshViewer key={selected} loadPreview={loadPreview} onInfo={onViewerInfo}/>:legacy?<LegacyViewer file={legacy} onAnalysis={analysis}/>:selected?
          <HolographicStage title={status} progress={chosen?.stage==='generating'&&stage==='generating'?chosen.progress:null}
            detail={preparing&&!previewError&&chosen?.status==='SUCCEEDED'?'Генерацията приключи успешно.':undefined}
            quiet={Boolean(previewError||missingPreview||stage==='failed'||stage==='expired')}
            onRetry={previewError?()=>setPreviewRevision(n=>n+1):undefined}/>:<StudioViewportEmpty/>}
        {chosen&&<div className={styles.info}>
          {viewerInfo&&<div><small>Полигони</small>{viewerInfo.polygons.toLocaleString('bg-BG')}</div>}
          {chosen.geometry&&<div><small>Геометрия</small>{chosen.geometry}</div>}
          {chosen.textureResolution&&<div><small>Текстури</small>{chosen.textureResolution}{chosen.pbr?' · PBR':''}</div>}
          <div><small>Формати</small>{chosen.files.filter(f=>!f.startsWith('texture_')&&f!=='mtl').map(f=>f.toUpperCase()).join(' · ')||'—'}</div>
          {chosen.finishedAt&&Date.parse(chosen.created)<=chosen.finishedAt&&<div><small>От заявката</small>{Math.round((chosen.finishedAt-Date.parse(chosen.created))/1000)} сек.</div>}
          {chosen.expiresAt&&<div><small>Достъп до</small>{new Date(chosen.expiresAt).toLocaleString('bg-BG',{timeZone:'Europe/Sofia'})}</div>}
          {chosen.stage!=='expired'&&<StudioDownloadMenu files={chosen.files} sizes={chosen.sizes} onDownload={f=>void download(chosen.id,f)}/>}
        </div>}
        {chosen?.state==='running'&&chosen.status==='PENDING'&&<button className={btn} onClick={()=>void cancel(chosen.id)}>Отмени чакаща задача</button>}
        {legacyLink&&<a className="text-xs underline" href={legacyLink} target="_blank" rel="noopener noreferrer">Отвори запазения файл</a>}
        {message&&<p role="status" className={styles.card+' text-xs'}>{message}</p>}
      </section>
      <section className={styles.panel+' '+styles.side+mobileClass('history')}>
        <button type="button" className={styles.tabletToggle} aria-expanded={!collapsed.history} onClick={()=>setCollapsed(c=>({...c,history:!c.history}))}>История <ChevronDown size={15}/></button>
        <div className={styles.scroll+' space-y-3 '+(collapsed.history?styles.tabletCollapsed:'')}>
          <h2 className="flex items-center gap-2 text-sm font-semibold"><History size={17} className="text-gold"/> История на генерациите ({config?.generations.length??0})</h2>
          <div className={styles.tabs+' '+styles.historyTabs}>{(['all','text','image','favorite'] as const).map(f=><button type="button" key={f} className={styles.tab+(historyFilter===f?' '+styles.active:'')} onClick={()=>setHistoryFilter(f)}>{({all:'Всички',text:'Текст',image:'Изображение',favorite:'Любими'})[f]}</button>)}</div>
          {!filtered.length&&<p className="text-xs text-muted">Няма резултати за този филтър.</p>}
          {filtered.map(g=>{
            const project=projects.find(p=>p.id===g.project)
            return <article key={g.id} className={styles.historyCard+(selected===g.id?' '+styles.selected:'')}>
              <button type="button" className={styles.thumb} aria-label="Преглед на модела" onClick={()=>selectGeneration(g.id)}>
                <HistoryThumbnail key={g.id} id={g.id} local={thumbs[g.id]} ready={g.stage==='ready'}/>
              </button>
              <div className="min-w-0 flex-1">
                <button type="button" className="block max-w-full truncate text-left text-xs font-semibold" onClick={()=>selectGeneration(g.id)}>{g.title??project?.title??'Проект'}</button>
                <div className="my-1 flex flex-wrap gap-1"><span className={styles.badge}>{({standard:'Standard',premium:'Premium',ultra:'Ultra'} as Record<string,string>)[g.tier??'']??'Модел'}</span>
                <span className={styles.badge}>{g.stage==='ready'?'Готов':g.stage==='failed'?(g.failure&&['content','copyright','public_person','inappropriate'].includes(g.failure)?'Отказано съдържание':'Неуспешен'):g.stage==='expired'?'Изтекъл':'Обработка'}</span></div>
                <p className="text-[10px] text-muted">{new Date(g.created).toLocaleString('bg-BG',{timeZone:'Europe/Sofia'})}</p>
              </div>
              <details className="relative shrink-0"><summary className="cursor-pointer list-none p-1" aria-label="Действия"><MoreHorizontal size={17}/></summary>
                <div className={styles.menu}>
                  <button type="button" onClick={()=>selectGeneration(g.id)}><Eye size={13} className="mr-1 inline"/> Преглед</button>
                  <button type="button" onClick={()=>void updateHistory(g,{favorite:!g.favorite})}><Heart size={13} className="mr-1 inline"/> {g.favorite?'Премахни от любими':'Добави в любими'}</button>
                  <button type="button" onClick={()=>{const title=window.prompt('Ново име на модела',g.title??project?.title??'');if(title?.trim())void updateHistory(g,{title:title.trim()})}}><Pencil size={13} className="mr-1 inline"/> Преименувай</button>
                  {g.files.includes('glb')&&<button type="button" onClick={()=>void download(g.id,'glb')}><Download size={13} className="mr-1 inline"/> Изтегли GLB</button>}
                  <button type="button" onClick={()=>void remove(g.project)}>Изтрий проект</button>
                </div>
              </details>
            </article>
          })}
          {moreHistory&&(config?.generations.length??0)>=50&&<button className={btn+' w-full'} disabled={loadingHistory} onClick={()=>void loadMore()}><ChevronDown size={15}/> Покажи още</button>}
          <details className="text-xs text-muted"><summary className="cursor-pointer">Покупки ({config?.purchases.length??0})</summary>
            {config?.purchases.map(p=><div key={p.id} className={styles.card+' mt-2'}>{p.label} · {money(p.price)} · {p.state}
              {p.state==='checkout_pending'&&<button className={btn} onClick={async()=>{if(confirm('Да прекратя ли плащането?')){try{await json('/api/studio/checkout/'+p.id,{method:'POST'});await refresh()}catch(e){setMessage((e as Error).message)}}}}>Прекрати</button>}
            </div>)}
          </details>
          <details className="text-xs text-muted"><summary className="cursor-pointer">Предишни запазени файлове</summary>
            {projects.filter(p=>p.ext&&!config?.generations.some(g=>g.project===p.id)).map(p=><button key={p.id} className={btn+' mt-2 w-full'} onClick={()=>void openLegacy(p)}><FileBox size={15}/> {p.title}</button>)}
          </details>
        </div>
      </section>
    </div>
    <p className="mt-2 text-[10px] text-muted">Времето за генерация зависи от модела и натоварването. Проверявай геометрията преди 3D печат.</p>
  </div>
}
