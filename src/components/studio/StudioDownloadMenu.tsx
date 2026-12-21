'use client'
import { ChevronDown, Download } from 'lucide-react'

const groups = [
  { title: 'За 3D печат', formats: ['stl','3mf'] },
  { title: 'Универсални', formats: ['glb','obj'] },
  { title: 'За 3D софтуер', formats: ['fbx','blend'] },
  { title: 'За AR', formats: ['usdz'] },
  { title: 'CAD', formats: ['dxf'] },
]
const descriptions: Record<string,string> = {
  stl:'Геометрия за слайсер', '3mf':'3D пакет', glb:'Визуализация и материали',
  obj:'Геометрия и материали в комплект', fbx:'3D сцена', blend:'Проект за Blender',
  usdz:'AR сцена', dxf:'CAD мрежа',
}
export default function StudioDownloadMenu({files,sizes,onDownload}:{files:string[];sizes:Record<string,number>;onDownload:(name:string)=>void}) {
  const available=groups.map(g=>({...g,formats:g.formats.filter(f=>files.includes(f))})).filter(g=>g.formats.length)
  if(!available.length)return null
  return <details className="min-w-0 max-w-full open:w-full">
    <summary className="inline-flex min-h-9 cursor-pointer list-none items-center gap-2 rounded-xl border border-line bg-white px-3 text-sm font-medium hover:border-gold"><Download size={16}/> Изтегли модела <ChevronDown size={15}/></summary>
    <div className="mt-2 space-y-3 rounded-xl border border-line bg-white p-3">
      {available.map(g=><div key={g.title} className="space-y-1">
        <p className="text-xs font-semibold text-muted">{g.title}</p>
        {g.formats.map(f=><button type="button" key={f} onClick={()=>onDownload(f)} className="flex min-h-11 w-full min-w-0 flex-wrap items-center gap-x-2 rounded-lg px-2 py-1 text-left text-sm hover:bg-subtle">
          <span className="font-semibold">{f.toUpperCase()}</span><span className="min-w-0 text-muted">{descriptions[f]}</span>
          {Number.isSafeInteger(sizes[f])&&sizes[f]>0&&<span className="text-xs text-muted">{(sizes[f]/1048576).toFixed(1)} MB</span>}
        </button>)}
      </div>)}
    </div>
  </details>
}
