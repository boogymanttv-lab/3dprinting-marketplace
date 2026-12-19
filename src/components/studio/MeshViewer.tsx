'use client'
import { useEffect,useRef,useState } from 'react'
import { STUDIO_GLB_LIMIT,validateGlb } from '@/lib/studio/glb'
type View='iso'|'front'|'side'|'top'
type Controls={update:(view:View,wire:boolean,textures:boolean)=>void;reset:()=>void}
const button='rounded-lg border border-line px-3 py-2 text-sm disabled:opacity-50'
function disposeModel(root:import('three').Object3D,extra:Iterable<import('three').Texture|null>=[]){
  const geometries=new Set<import('three').BufferGeometry>(),materials=new Set<import('three').Material>()
  root.traverse(o=>{const m=o as import('three').Mesh
    if(m.geometry)geometries.add(m.geometry)
    for(const a of Array.isArray(m.material)?m.material:[m.material])if(a)materials.add(a)
  })
  const textures=new Set<import('three').Texture>()
  for(const t of extra)if(t)textures.add(t)
  for(const m of materials){
    for(const v of Object.values(m))if(v&&typeof v==='object'&&'isTexture' in v&&v.isTexture)textures.add(v as import('three').Texture)
    m.dispose()
  }
  for(const t of textures){t.dispose();if(typeof ImageBitmap!=='undefined'&&t.source?.data instanceof ImageBitmap)t.source.data.close()}
  for(const g of geometries)g.dispose()
}
export default function MeshViewer({url}:{url:string}){
  const host=useRef<HTMLDivElement>(null), api=useRef<Controls|null>(null), panel=useRef<HTMLElement>(null)
  const [view,setView]=useState<View>('iso'),[wire,setWire]=useState(false),[textures,setTextures]=useState(true)
  const [expanded,setExpanded]=useState(false),[state,setState]=useState('Зареждане на модела…'),[ready,setReady]=useState(false)
  const current=useRef({view,wire,textures})
  useEffect(()=>{current.current={view,wire,textures};api.current?.update(view,wire,textures)},[view,wire,textures])
  useEffect(()=>{
    let disposed=false,cleanup=()=>{}
    const controller=new AbortController()
    async function load(){
      try{
        const response=await fetch(url,{signal:controller.signal,credentials:url.startsWith('/api/studio/')?'same-origin':'omit',referrerPolicy:'no-referrer'})
        if(disposed)return
        setReady(false);setState('Зареждане на модела…')
        if(!response.ok||Number(response.headers.get('content-length')??0)>STUDIO_GLB_LIMIT)throw new Error('Моделът е недостъпен.')
        const buffer=await response.arrayBuffer();validateGlb(buffer)
        const THREE=await import('three')
        const {GLTFLoader}=await import('three/examples/jsm/loaders/GLTFLoader.js')
        const {OrbitControls}=await import('three/examples/jsm/controls/OrbitControls.js')
        const manager=new THREE.LoadingManager()
        manager.setURLModifier(u=>{if(!/^(blob:|data:)/i.test(u))throw new Error('Външен ресурс.');return u})
        const gltf=await new GLTFLoader(manager).parseAsync(buffer,'')
        cleanup=()=>disposeModel(gltf.scene)
        if(disposed||!host.current){cleanup();return}
        const scene=new THREE.Scene();scene.background=new THREE.Color(0xebe8f6)
        const root=new THREE.Group(),box=new THREE.Box3().setFromObject(gltf.scene),center=box.getCenter(new THREE.Vector3()),size=box.getSize(new THREE.Vector3())
        const radius=size.length()/2
        if(!Number.isFinite(radius)||radius<=0)throw new Error('Невалидни размери.')
        root.add(gltf.scene);root.position.copy(center).multiplyScalar(-1);scene.add(root)
        scene.add(new THREE.HemisphereLight(0xffffff,0x777777,2.1))
        const light=new THREE.DirectionalLight(0xffffff,2.4);light.position.set(3,5,4);scene.add(light)
        const camera=new THREE.PerspectiveCamera(42,1,Math.max(radius/10000,.00001),radius*100)
        const renderer=new THREE.WebGLRenderer({antialias:true,alpha:false})
        renderer.setPixelRatio(Math.min(window.devicePixelRatio,1.5))
        renderer.outputColorSpace=THREE.SRGBColorSpace
        host.current.replaceChildren(renderer.domElement)
        const controls=new OrbitControls(camera,renderer.domElement)
        controls.enableDamping=false;controls.minDistance=radius*.15;controls.maxDistance=radius*30
        const maps=new Map<import('three').MeshStandardMaterial,import('three').Texture|null>()
        gltf.scene.traverse(o=>{const m=o as import('three').Mesh
          for(const mat of Array.isArray(m.material)?m.material:[m.material])if(mat&&'wireframe' in mat){
            const a=mat as import('three').MeshStandardMaterial;maps.set(a,a.map??null)
          }
        })
        const render=()=>renderer.render(scene,camera)
        let previous:View|undefined
        const update=(v:View,w:boolean,t:boolean)=>{
          for(const [mat,map] of maps){mat.wireframe=w;mat.map=t?map:null;mat.needsUpdate=true}
          if(previous!==v){
            const d=radius*3.1
            camera.position.set(v==='front'?0:v==='side'?d:v==='top'?0:d*.8,v==='top'?d:v==='iso'?d*.65:0,v==='top'?.0001:v==='side'?0:d)
            controls.target.set(0,0,0);controls.update();previous=v
          }
          render()
        }
        const resize=()=>{const w=host.current?.clientWidth||320,h=host.current?.clientHeight||320
          renderer.setSize(w,h);camera.aspect=w/h;camera.updateProjectionMatrix();render()}
        controls.addEventListener('change',render)
        const observer=new ResizeObserver(resize);observer.observe(host.current)
        api.current={update,reset:()=>{previous=undefined;update('iso',current.current.wire,current.current.textures)}}
        cleanup=()=>{
          api.current=null;observer.disconnect();controls.removeEventListener('change',render);controls.dispose()
          disposeModel(gltf.scene,maps.values())
          renderer.dispose();renderer.forceContextLoss();renderer.domElement.remove()
        }
        resize();update(current.current.view,current.current.wire,current.current.textures);setReady(true);setState('')
      }catch(e){if(!disposed){cleanup();setState(e instanceof Error?e.message:'Прегледът е недостъпен.');setReady(false)}}
    }
    void load()
    return()=>{disposed=true;controller.abort();cleanup()}
  },[url])
  useEffect(()=>{
    const onKey=(e:KeyboardEvent)=>{if(e.key==='Escape')setExpanded(false)}
    window.addEventListener('keydown',onKey);return()=>window.removeEventListener('keydown',onKey)
  },[])
  return <section ref={panel} className={expanded?'fixed inset-0 z-50 flex flex-col gap-3 bg-white p-4':'space-y-3'}>
    <div ref={host} className={expanded?'min-h-0 flex-1 overflow-hidden rounded-xl':'h-[320px] w-full overflow-hidden rounded-xl bg-[#ebe8f6] lg:h-[480px]'} aria-label="Интерактивен 3D модел"/>
    {state&&<p role="status" className="text-sm">{state}</p>}
    <div className="flex flex-wrap items-center gap-2">
      {(['iso','front','side','top'] as const).map(v=><button type="button" className={button+(view===v?' border-gold bg-[#f7f2ff] text-gold':'')} key={v} disabled={!ready} aria-pressed={view===v} onClick={()=>setView(v)}>{({iso:'Изометричен',front:'Отпред',side:'Отстрани',top:'Отгоре'})[v]}</button>)}
      <button type="button" className={button} disabled={!ready} onClick={()=>{setView('iso');api.current?.reset()}}>Центрирай</button>
      <label className="text-sm"><input type="checkbox" checked={wire} onChange={e=>setWire(e.target.checked)}/> Wireframe</label>
      <label className="text-sm"><input type="checkbox" checked={textures} onChange={e=>setTextures(e.target.checked)}/> Текстури</label>
      <button type="button" className={button} onClick={()=>setExpanded(!expanded)}>{expanded?'Затвори':'Цял екран'}</button>
    </div>
    <p className="text-xs text-muted">Завъртане с плъзгане · мащабиране с колелцето или два пръста · преместване с десен бутон или два пръста.</p>
  </section>
}
