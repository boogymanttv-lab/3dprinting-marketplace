'use client'
import { useEffect, useRef, useState } from 'react'
import { check3mf } from '@/lib/studio/archive'
import { MAX_TRIANGLES, type Analysis } from '@/lib/studio/geometry'

type View = 'iso'|'front'|'top'|'side'
type Tools = { render:(wire:boolean,axes:boolean,bounds:boolean,bg:string,view:View,scale:number)=>void }
export default function StudioViewer({ file, onAnalysis }: { file:File|null; onAnalysis:(a:Analysis|null)=>void }) {
  const host=useRef<HTMLDivElement>(null), tools=useRef<Tools|null>(null)
  const [wire,setWire]=useState(false),[axes,setAxes]=useState(true),[bounds,setBounds]=useState(false)
  const [bg,setBg]=useState('#e8edf2'),[view,setView]=useState<View>('iso'),[scale,setScale]=useState(1)
  const [state,setState]=useState(''), [revision,setRevision]=useState(0)
  const callback=useRef(onAnalysis)
  useEffect(()=>{callback.current=onAnalysis},[onAnalysis])
  useEffect(()=>{
    if(!file || !host.current)return
    let disposed=false, cleanup=()=>{}, worker:Worker|undefined
    const ext=file.name.split('.').pop()?.toLowerCase()??''
    const load=async()=>{
      try{
        const buffer=await file.arrayBuffer()
        if(disposed)return
        if(ext==='3mf')check3mf(buffer)
        if(ext==='stl'||ext==='obj'){
          const a=await new Promise<Analysis>((resolve,reject)=>{
            worker=new Worker(new URL('../../lib/studio/analysis.worker.ts',import.meta.url))
            const timer=setTimeout(()=>{worker?.terminate();reject(new Error('Анализът отне твърде много време.'))},15000)
            worker.onmessage=(e:MessageEvent<{analysis?:Analysis;error?:string}>)=>{
              clearTimeout(timer);worker?.terminate()
              if(e.data.analysis)resolve(e.data.analysis);else reject(new Error(e.data.error??'Невалиден модел.'))
            }
            worker.onerror=()=>{clearTimeout(timer);worker?.terminate();reject(new Error('Грешка при анализа.'))}
            const copy=buffer.slice(0);worker.postMessage({buffer:copy,ext},[copy])
          })
          if(disposed)return
          callback.current(a)
        }
        if(!['stl','obj','3mf'].includes(ext))throw new Error('За този формат няма локален преглед.')
        const THREE=await import('three')
        const {OrbitControls}=await import('three/examples/jsm/controls/OrbitControls.js')
        let object:import('three').Object3D
        if(ext==='stl'){
          const {STLLoader}=await import('three/examples/jsm/loaders/STLLoader.js')
          const g=new STLLoader().parse(buffer)
          if((g.getAttribute('position')?.count??0)/3>MAX_TRIANGLES){g.dispose();throw new Error('Твърде много полигони за преглед.')}
          object=new THREE.Mesh(g,new THREE.MeshStandardMaterial({color:0x9caabd}))
        }else if(ext==='obj'){
          const {OBJLoader}=await import('three/examples/jsm/loaders/OBJLoader.js')
          object=new OBJLoader().parse(new TextDecoder().decode(buffer))
        }else{
          const {ThreeMFLoader}=await import('three/examples/jsm/loaders/3MFLoader.js')
          // 3MF units are declared in the model XML; normalize to millimetres.
          const {unzipSync}=await import('three/examples/jsm/libs/fflate.module.js')
          const parts=unzipSync(new Uint8Array(buffer),{filter:f=>f.name.toLowerCase().endsWith('.model')})
          const units=new Set(Object.values(parts).map(bytes=>{
            const xml=new TextDecoder().decode(bytes)
            const doc=new DOMParser().parseFromString(xml,'application/xml')
            return doc.documentElement.getAttribute('unit')||'millimeter'
          }))
          if(units.size!==1)throw new Error('Несъвместими 3MF мерни единици.')
          const factors:Record<string,number>={micron:.001,millimeter:1,centimeter:10,meter:1000,inch:25.4,foot:304.8}
          const factor=factors[[...units][0]]
          if(!factor)throw new Error('Неподдържана 3MF мерна единица.')
          object=new ThreeMFLoader().parse(buffer)
          object.scale.multiplyScalar(factor)
        }
        let triangles=0
        object.traverse(o=>{const m=o as import('three').Mesh;if(m.geometry){triangles+=(m.geometry.index?.count??m.geometry.getAttribute('position')?.count??0)/3}})
        if(triangles>MAX_TRIANGLES)throw new Error('Твърде много полигони за преглед.')
        if(disposed||!host.current)return
        const box=new THREE.Box3().setFromObject(object), size=box.getSize(new THREE.Vector3()), center=box.getCenter(new THREE.Vector3())
        const radius=size.length(); if(!Number.isFinite(radius)||radius<=0)throw new Error('Невалидни размери.')
        const holder=new THREE.Group();holder.add(object);holder.position.copy(center).multiplyScalar(-1)
        const scene=new THREE.Scene();scene.add(holder,new THREE.AmbientLight(0xffffff,1.8))
        const light=new THREE.DirectionalLight(0xffffff,2);light.position.set(1,2,3);scene.add(light)
        const axis=new THREE.AxesHelper(radius*.3), helper=new THREE.BoxHelper(holder,0x3c6b8c);scene.add(axis,helper)
        const camera=new THREE.PerspectiveCamera(42,1,Math.max(.001,radius/10000),radius*100)
        const renderer=new THREE.WebGLRenderer({antialias:true});renderer.setPixelRatio(Math.min(devicePixelRatio,1.5))
        host.current.replaceChildren(renderer.domElement)
        const controls=new OrbitControls(camera,renderer.domElement)
        const render=()=>renderer.render(scene,camera)
        const resize=()=>{const w=host.current?.clientWidth||300,h=host.current?.clientHeight||300;renderer.setSize(w,h);camera.aspect=w/h;camera.updateProjectionMatrix();render()}
        controls.addEventListener('change',render)
        const observer=new ResizeObserver(resize);observer.observe(host.current)
        tools.current={render:(w,a,b,color,v,s)=>{
          object.traverse(o=>{const m=o as import('three').Mesh;if(m.material){for(const mat of Array.isArray(m.material)?m.material:[m.material])if('wireframe' in mat)(mat as import('three').MeshStandardMaterial).wireframe=w}})
          holder.scale.setScalar(s);holder.position.copy(center).multiplyScalar(-s)
          axis.visible=a;helper.visible=b;helper.update();scene.background=new THREE.Color(color)
          const r=radius*s*.95
          camera.position.set(v==='front'?0:v==='side'?r:r,v==='top'?r*1.5:v==='front'?0:r*.8,v==='top'?.001:v==='side'?0:r)
          controls.target.set(0,0,0);controls.update();render()
        }}
        cleanup=()=>{tools.current=null;observer.disconnect();controls.removeEventListener('change',render);controls.dispose();renderer.dispose();helper.dispose();axis.dispose();object.traverse(o=>{const m=o as import('three').Mesh;m.geometry?.dispose();for(const mat of Array.isArray(m.material)?m.material:[m.material])mat?.dispose()})}
        resize();setState('ready');setRevision(n=>n+1)
        if(ext==='3mf'){
          object.updateMatrixWorld(true)
          const data=new Float32Array(triangles*9), v=new THREE.Vector3()
          let i=0
          object.traverse(o=>{
            const m=o as import('three').Mesh
            if(!m.geometry)return
            const pos=m.geometry.getAttribute('position'), idx=m.geometry.index
            if(!pos)return
            const count=idx?.count??pos.count
            for(let j=0;j<count;j++){
              v.fromBufferAttribute(pos,idx?idx.getX(j):j).applyMatrix4(m.matrixWorld)
              data[i++]=v.x;data[i++]=v.y;data[i++]=v.z
            }
          })
          worker=new Worker(new URL('../../lib/studio/analysis.worker.ts',import.meta.url))
          worker.onmessage=(e:MessageEvent<{analysis?:Analysis}>)=>{if(!disposed)callback.current(e.data.analysis??null);worker?.terminate()}
          worker.postMessage({triangles:data},[data.buffer])
        }

      }catch(e){if(!disposed)setState(e instanceof Error?e.message:'Прегледът е недостъпен.')}
    }
    void load()
    return()=>{disposed=true;worker?.terminate();cleanup();callback.current(null)}
  },[file])
  useEffect(()=>{tools.current?.render(wire,axes,bounds,bg,view,scale)},[wire,axes,bounds,bg,view,scale,revision])
  return <section className="space-y-3">
    <div ref={host} className="aspect-[4/3] w-full overflow-hidden rounded-xl border border-line bg-subtle" aria-label="Интерактивен 3D преглед" />
    {state && state!=='ready' && <p role="status">{state}</p>}
    <div className="flex flex-wrap gap-3 text-sm">
      {(['iso','front','top','side'] as const).map(v=><button type="button" className="rounded border border-line px-2 py-1" key={v} onClick={()=>setView(v)}>{({iso:'Изометричен',front:'Отпред',top:'Отгоре',side:'Отстрани'})[v]}</button>)}
      <label><input type="checkbox" checked={wire} onChange={e=>setWire(e.target.checked)} /> Wireframe</label>
      <label><input type="checkbox" checked={axes} onChange={e=>setAxes(e.target.checked)} /> Оси</label>
      <label><input type="checkbox" checked={bounds} onChange={e=>setBounds(e.target.checked)} /> Bounding box</label>
      <label>Фон <input type="color" value={bg} onChange={e=>setBg(e.target.value)} /></label>
      <label>Мащаб на изгледа <input type="range" min=".25" max="3" step=".25" value={scale} onChange={e=>setScale(Number(e.target.value))} /> {scale}×</label>
    </div>
    <p className="text-xs text-muted">Мащабът променя само изгледа. Размерите и STL са в mm.</p>
  </section>
}
