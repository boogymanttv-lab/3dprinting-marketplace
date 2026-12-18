'use client'
import { useCallback,useEffect,useState } from 'react'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { makeShape,textMask,type Shape } from '@/lib/studio/parametric'
import { exportStl,type Analysis } from '@/lib/studio/geometry'
import { MATERIALS,MATERIAL_LABELS_MFG,TECHNOLOGIES,TECHNOLOGY_LABELS } from '@/lib/manufacturing/spec'

const Viewer=dynamic(()=>import('./StudioViewer'),{ssr:false,loading:()=> <p>Зареждане на прегледа…</p>})
type Mode='upload'|'parametric'|'text'|'image'
type Settings={style?:string;detail?:string;material?:string;technology?:string;x?:number;y?:number;z?:number;quantity?:number;requirements?:string}
type Project={id:string;title:string;description:string;mode:string;settings:Settings;ext:string|null;state:string}
const box='w-full rounded-lg border border-line bg-white px-3 py-2 text-sm text-ink'
const btn='min-h-11 rounded-lg border border-line px-3 py-2 text-sm font-medium hover:border-ink disabled:opacity-50'
const primary='min-h-11 rounded-lg bg-gold px-4 py-2 text-sm font-medium text-white disabled:opacity-50'
const labels:Record<Mode,string>={upload:'Собствен модел',parametric:'Параметричен модел',text:'Текст към 3D',image:'Изображение към 3D'}
const ext=(f:File)=>f.name.split('.').pop()?.toLowerCase()==='jpeg'?'jpg':f.name.split('.').pop()?.toLowerCase()??''
export default function StudioApp(){
  const router=useRouter()
  const [mode,setMode]=useState<Mode>('upload'),[title,setTitle]=useState(''),[description,setDescription]=useState('')
  const [settings,setSettings]=useState<Settings>({quantity:1,detail:'standard',style:'realistic'})
  const [file,setFile]=useState<File|null>(null),[analysis,setAnalysis]=useState<Analysis|null>(null)
  const [projects,setProjects]=useState<Project[]>([]),[signedIn,setSignedIn]=useState(false),[busy,setBusy]=useState(false)
  const [message,setMessage]=useState(''),[saved,setSaved]=useState<string|null>(null)
  const [shape,setShape]=useState<Shape>('plaque'),[shapeText,setShapeText]=useState('3DPrintingBG')
  const [width,setWidth]=useState(70),[height,setHeight]=useState(30),[thickness,setThickness]=useState(3)
  const [machine,setMachine]=useState({x:'',y:'',z:''})
  const refresh=useCallback(async()=>{const r=await fetch('/api/studio/projects',{cache:'no-store'});if(r.ok){setSignedIn(true);setProjects((await r.json()).projects)}else setSignedIn(false)},[])
  useEffect(()=>{
    let active=true
    fetch('/api/studio/projects',{cache:'no-store'}).then(async r=>{
      if(!active)return
      if(r.ok){const data=await r.json();if(active){setSignedIn(true);setProjects(data.projects)}}
      else setSignedIn(false)
    }).catch(()=>{})
    return()=>{active=false}
  },[])
  function change(){setSaved(null);setMessage('')}
  function selectFile(f?:File){
    if(!f)return
    const e=ext(f), allowed=mode==='image'?['png','jpg','webp']:['stl','obj','3mf','step','stp']
    if(!allowed.includes(e)||f.size<16||f.size>(mode==='image'?5242880:26214400)){setMessage('Неподдържан тип или размер на файла.');return}
    change();setFile(f);setAnalysis(null);setSettings(s=>({...s,x:undefined,y:undefined,z:undefined}))
  }
  function generate(){
    try{
      const data=makeShape({shape,width,height,thickness,text:shapeText},textMask(shapeText,shape==='keychain'))
      const f=new File([exportStl(data)],shape+'.stl',{type:'model/stl'})
      change();setFile(f);setAnalysis(null);setSettings(s=>({...s,x:undefined,y:undefined,z:undefined}))
      setMessage('STL е създаден локално.')
    }catch(e){setMessage(e instanceof Error?e.message:'Невалидни размери.')}
  }
  const onAnalysis=useCallback((a:Analysis|null)=>setAnalysis(a),[])
  const patch=(k:keyof Settings,v:string|number|undefined)=>{change();setSettings(s=>({...s,[k]:v}))}
  async function save(){
    if(saved)return saved
    if(file&&['stl','obj','3mf'].includes(ext(file))&&!analysis){setMessage('Изчакай успешния геометричен анализ.');return null}
    if(!title.trim()){setMessage('Въведи заглавие.');return null}
    if(!signedIn){setMessage('Влез в профила, за да запазиш проекта.');return null}
    if((mode==='upload'||mode==='parametric')&&!file){setMessage('Избери или създай модел.');return null}
    if(mode==='image'&&!file){setMessage('Избери изображение.');return null}
    if(mode==='text'&&!description.trim()){setMessage('Добави описание.');return null}
    setBusy(true);setMessage('')
    try{
      const r=await fetch('/api/studio/projects',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({title,description,mode,settings:{...settings,x:settings.x??analysis?.dimensions.x,y:settings.y??analysis?.dimensions.y,z:settings.z??analysis?.dimensions.z},ext:file?ext(file):null,bytes:file?.size??0})})
      const p=await r.json();if(!r.ok)throw new Error(p.error)
      if(file){
        const {error}=await createClient().storage.from('request-files').uploadToSignedUrl(p.path,p.token,file)
        if(error)throw new Error('Качването е неуспешно.')
        const confirm=await fetch('/api/studio/projects/'+p.id,{method:'POST'}), result=await confirm.json()
        if(!confirm.ok)throw new Error(result.error)
      }
      setSaved(p.id);setMessage('Проектът е запазен.');await refresh();return p.id as string
    }catch(e){setMessage(e instanceof Error?e.message:'Неуспешно запазване.');return null}finally{setBusy(false)}
  }
  async function load(p:Project){
    setBusy(true);setMessage('')
    try{
      let f:File|null=null
      if(p.state==='pending')throw new Error('Незавършено качване. Създай нов проект.')
      if(p.state==='ready'){
        const r=await fetch('/api/studio/projects/'+p.id+'/file',{cache:'no-store'}), d=await r.json()
        if(!r.ok)throw new Error(d.error)
        const blob=await fetch(d.url).then(x=>{if(!x.ok)throw new Error('Файлът е недостъпен.');return x.blob()})
        f=new File([blob],p.id+'.'+d.ext,{type:blob.type})
      }
      setMode(['upload','parametric','text','image'].includes(p.mode)?p.mode as Mode:'upload')
      setTitle(p.title);setDescription(p.description);setSettings(p.settings??{});setFile(f);setAnalysis(null);setSaved(p.id);setMessage('Проектът е зареден.')
    }catch(e){setMessage(e instanceof Error?e.message:'Грешка при зареждане.')}finally{setBusy(false)}
  }
  async function request(){
    const id=saved??await save()
    if(id)router.push('/requests/new?studio='+encodeURIComponent(id))
  }
  const model=file&&['stl','obj','3mf','step','stp'].includes(ext(file))
  const fits=analysis&&Object.values(machine).every(v=>Number(v)>0)?[analysis.dimensions.x,analysis.dimensions.y,analysis.dimensions.z].every((v,i)=>v<=Number([machine.x,machine.y,machine.z][i])):null
  return <main className="studio-workspace mx-auto max-w-6xl space-y-5 px-4 py-7 text-ink sm:px-6">
    <header><p className="eyebrow mb-2">Работно пространство</p><h1 className="text-3xl font-semibold">3D Studio</h1><p className="mt-2 text-muted">Подготви модел, провери геометрията и заяви производство.</p></header>
    <div className="flex flex-wrap gap-2" role="group" aria-label="Инструмент">{(Object.keys(labels) as Mode[]).map(m=><button key={m} className={mode===m?primary:btn} onClick={()=>{setMode(m);setFile(null);setAnalysis(null);change()}}>{labels[m]}</button>)}</div>
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <section className="space-y-4 rounded-xl border border-line bg-white p-4 sm:p-5">
        <h2 className="text-xl font-semibold">1. Подготовка на проекта</h2>
        {(mode==='text'||mode==='image')&&<p className="rounded-lg bg-subtle p-3 text-sm">AI генерирането предстои. Можеш да запазиш описание или изображение като проект. Няма изпращане към доставчик.</p>}
        <label className="block text-sm">Заглавие<input className={box} value={title} maxLength={120} onChange={e=>{setTitle(e.target.value);change()}} /></label>
        <label className="block text-sm">Описание<textarea className={box} rows={4} maxLength={2000} value={description} onChange={e=>{setDescription(e.target.value);change()}} /></label>
        {(mode==='upload'||mode==='image')&&<label className="block text-sm">{mode==='image'?'Изображение до 5 MB':'Модел до 25 MB'}<input className={box} type="file" accept={mode==='image'?'.png,.jpg,.jpeg,.webp':'.stl,.obj,.3mf,.step,.stp'} onChange={e=>selectFile(e.target.files?.[0])} /></label>}
        {mode==='parametric'&&<div className="space-y-3">
          <label className="block text-sm">Форма<select className={box} value={shape} onChange={e=>{setShape(e.target.value as Shape);setFile(null);setAnalysis(null);change()}}>{Object.entries({plaque:'Текстова табелка',keychain:'Ключодържател',box:'Кутия / плътен блок',cylinder:'Цилиндър'}).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
          {(shape==='plaque'||shape==='keychain')&&<label className="block text-sm">Текст<input className={box} maxLength={24} value={shapeText} onChange={e=>{setShapeText(e.target.value);setFile(null);setAnalysis(null);change()}} /></label>}
          <div className="grid grid-cols-3 gap-2">{([['Ширина',width,setWidth],['Височина',height,setHeight],['Дебелина',thickness,setThickness]] as const).map(([l,v,set])=><label key={l} className="text-sm">{l} (mm)<input className={box} type="number" min={2} max={250} value={v} onChange={e=>{set(Number(e.target.value));setFile(null);setAnalysis(null);change()}} /></label>)}</div>
          <button className={primary} onClick={generate}>Създай STL локално</button>
        </div>}
        {(mode==='text'||mode==='image')&&<div className="grid grid-cols-2 gap-2"><label className="text-sm">Стил<select className={box} value={settings.style??'realistic'} onChange={e=>patch('style',e.target.value)}><option value="realistic">Реалистичен</option><option value="stylized">Стилизиран</option></select></label><label className="text-sm">Детайлност<select className={box} value={settings.detail??'standard'} onChange={e=>patch('detail',e.target.value)}><option value="standard">Стандартна</option><option value="high">Висока</option></select></label></div>}
        {file&&<p className="break-all text-sm text-muted">{file.name}</p>}
        <div className="flex flex-wrap gap-2"><button className={primary} disabled={busy} onClick={()=>void save()}>Запази проект</button>{!signedIn&&<Link className={btn} href="/login?redirectTo=/studio">Вход</Link>}{file&&<button className={btn} onClick={()=>{
          const url=URL.createObjectURL(file),a=document.createElement('a')
          a.href=url;a.download=file.name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)
        }}>Изтегли файл</button>}</div>
      </section>
      <section className="studio-preview space-y-4 rounded-lg border border-line bg-white p-4 sm:p-5">
        <h2 className="text-xl font-semibold">2. Преглед и анализ</h2>
        {model&&['stl','obj','3mf'].includes(ext(file!))?<Viewer file={file} onAnalysis={onAnalysis}/>:<p className="rounded-lg bg-subtle p-5 text-sm text-muted">{model?'STEP се проверява от производителя.':'Избери модел за преглед.'}</p>}
        {analysis&&<div className="space-y-2 text-sm"><p>Размери X × Y × Z: {Object.values(analysis.dimensions).map(n=>n.toFixed(2)).join(' × ')} mm</p><p>Върхове {analysis.vertices} · Триъгълници {analysis.triangles}</p><p>Отворени ръбове {analysis.openEdges} · Неформални ръбове {analysis.nonManifoldEdges} · Дегенерирали {analysis.degenerate}</p><p>Обем: {analysis.volumeMm3==null?'неопределим':analysis.volumeMm3.toFixed(2)+' mm³'}</p><p className="text-muted">Предварителният анализ не гарантира печат. Производителят потвърждава пригодността.</p></div>}
        {analysis&&<div><p className="text-sm">Провери спрямо работен обем на машина (mm)</p><div className="grid grid-cols-3 gap-2">{(['x','y','z'] as const).map(k=><input key={k} className={box} aria-label={'Машина '+k} type="number" min="1" value={machine[k]} placeholder={k.toUpperCase()} onChange={e=>setMachine(s=>({...s,[k]:e.target.value}))}/>)}</div>{fits!==null&&<p className="text-sm">{fits?'Размерите се побират при тази ориентация.':'Размерите надвишават въведения обем.'}</p>}</div>}
      </section>
    </div>
    <section className="space-y-3 rounded-xl border border-line p-4"><h2 className="text-xl font-semibold">3. Производствени изисквания</h2>
      <div className="grid gap-3 sm:grid-cols-3"><label className="text-sm">Материал<select className={box} value={settings.material??''} onChange={e=>patch('material',e.target.value)}><option value="">Не знам</option>{MATERIALS.map(v=><option key={v} value={v}>{MATERIAL_LABELS_MFG[v]}</option>)}</select></label>
      <label className="text-sm">Технология<select className={box} value={settings.technology??''} onChange={e=>patch('technology',e.target.value)}><option value="">Не знам</option>{TECHNOLOGIES.map(v=><option key={v} value={v}>{TECHNOLOGY_LABELS[v]}</option>)}</select></label>
      <label className="text-sm">Количество<input className={box} type="number" min={1} max={100000} value={settings.quantity??1} onChange={e=>patch('quantity',Number(e.target.value))}/></label></div>
      <fieldset><legend className="text-sm">Желани размери (mm)</legend>
        <div className="grid grid-cols-3 gap-2">{(['x','y','z'] as const).map(k=><label key={k} className="text-sm">{k.toUpperCase()}<input className={box} type="number" min=".01" max="5000" step="any" value={settings[k]??analysis?.dimensions[k]??''} onChange={e=>patch(k,e.target.value===''?undefined:Number(e.target.value))}/></label>)}</div>
        <p className="text-xs text-muted">Размерите са указания към производителя. Файлът остава непроменен.</p>
      </fieldset>
      <label className="block text-sm">Допълнителни изисквания<textarea className={box} maxLength={1000} value={settings.requirements??''} onChange={e=>patch('requirements',e.target.value)}/></label>
      <button className={primary} disabled={busy||!model} onClick={()=>void request()}>Заяви производство</button>
    </section>
    {message&&<p role="status" className="rounded-lg bg-subtle p-3 text-sm">{message}</p>}
    <section id="projects" className="space-y-3 border-t border-line pt-5"><h2 className="text-xl font-semibold">Моите проекти</h2>{!signedIn&&<Link href="/login?redirectTo=/studio" className={btn}>Влез, за да видиш проектите си</Link>}{signedIn&&projects.length===0&&<p className="text-muted">Няма запазени проекти.</p>}{projects.map(p=><button key={p.id} disabled={busy} className={btn+' mr-2'} onClick={()=>void load(p)}>{p.title} · {p.state==='draft'?'Чернова':p.ext??'Чернова'}</button>)}</section>
    <Link href="/requests" className="text-sm underline">Производствени заявки</Link>
  </main>
}
