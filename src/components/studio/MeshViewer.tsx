'use client'
import { useEffect,useRef,useState } from 'react'
import HolographicStage from './HolographicStage'
import styles from './holographic.module.css'
import { validateGlb } from '@/lib/studio/glb'
import { previewTextures } from '@/lib/studio/preview-textures'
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
export default function MeshViewer({loadPreview}:{loadPreview:(signal:AbortSignal)=>Promise<ArrayBuffer>}){
  const host=useRef<HTMLDivElement>(null), api=useRef<Controls|null>(null)
  const [view,setView]=useState<View>('iso'),[wire,setWire]=useState(false),[textures,setTextures]=useState(true)
  const [expanded,setExpanded]=useState(false),[state,setState]=useState('Зареждаме GLB модела'),[ready,setReady]=useState(false)
  const [failure,setFailure]=useState(false),[revision,setRevision]=useState(0),[revealing,setRevealing]=useState(false)
  const current=useRef({view,wire,textures})
  useEffect(()=>{current.current={view,wire,textures};api.current?.update(view,wire,textures)},[view,wire,textures])
  useEffect(()=>{
    let disposed=false,cleanup=()=>{}
    const controller=new AbortController()
    async function load(){
      try{
        const THREE=await import('three')
        const {GLTFLoader}=await import('three/examples/jsm/loaders/GLTFLoader.js')
        const {OrbitControls}=await import('three/examples/jsm/controls/OrbitControls.js')
        if(disposed||!host.current)return
        let renderer:import('three').WebGLRenderer
        try{renderer=new THREE.WebGLRenderer({antialias:true,alpha:false,powerPreference:'low-power'})}
        catch{setFailure(true);setState('Интерактивният преглед изисква WebGL. Можеш да изтеглиш модела.');return}
        const releaseRenderer=()=>{renderer.dispose();renderer.forceContextLoss();renderer.domElement.remove()}
        const loader=new GLTFLoader(managerForPreview())
        function managerForPreview(){
          const manager=new THREE.LoadingManager()
          manager.setURLModifier(u=>{if(!/^(blob:|data:)/i.test(u))throw new Error('Външен ресурс.');return u})
          return manager
        }
        const preview=previewTextures(loader,bitmap=>new THREE.Texture(bitmap),Math.max(1,Math.min(
          renderer.capabilities.maxTextureSize,window.innerWidth<768?2048:4096)))
        cleanup=()=>{preview.dispose();releaseRenderer()}
        let buffer:ArrayBuffer
        try{buffer=await loadPreview(AbortSignal.any([controller.signal,AbortSignal.timeout(90000)]))}
        catch(error){
          if(disposed||controller.signal.aborted)return
          setState('Връзката прекъсна. Опитваме да заредим същия файл.')
          await new Promise<void>(resolve=>{
            const timer=setTimeout(()=>{controller.signal.removeEventListener('abort',cancel);resolve()},1500)
            function cancel(){clearTimeout(timer);resolve()}
            controller.signal.addEventListener('abort',cancel,{once:true})
          })
          if(disposed||controller.signal.aborted)return
          setState('Зареждаме GLB модела')
          buffer=await loadPreview(AbortSignal.any([controller.signal,AbortSignal.timeout(90000)])).catch(()=>{throw error})
        }
        if(disposed)return
        validateGlb(buffer)
        let parseAbandoned=false
        let parseTimer:ReturnType<typeof setTimeout>|undefined
        const parsing=loader.parseAsync(buffer,'').then(result=>{
          if(parseAbandoned)disposeModel(result.scene)
          return result
        })
        const gltf=await Promise.race([parsing,new Promise<never>((_,reject)=>{
          parseTimer=setTimeout(()=>{parseAbandoned=true;reject(new Error('GLB parse timed out'))},90000)
        })]).finally(()=>clearTimeout(parseTimer))
        if(preview.hasFailed()){disposeModel(gltf.scene);throw new Error('Texture decoding failed')}
        if(disposed||!host.current){disposeModel(gltf.scene);return}
        cleanup=()=>{disposeModel(gltf.scene);preview.dispose();releaseRenderer()}
        const scene=new THREE.Scene();scene.background=new THREE.Color(0xebe8f6)
        const root=new THREE.Group(),box=new THREE.Box3().setFromObject(gltf.scene),center=box.getCenter(new THREE.Vector3()),size=box.getSize(new THREE.Vector3())
        const radius=size.length()/2
        if(!Number.isFinite(radius)||radius<=0)throw new Error('Невалидни размери.')
        root.add(gltf.scene);root.position.copy(center).multiplyScalar(-1);scene.add(root)
        scene.add(new THREE.HemisphereLight(0xffffff,0x777777,2.1))
        const light=new THREE.DirectionalLight(0xffffff,2.4);light.position.set(3,5,4);scene.add(light)
        const camera=new THREE.PerspectiveCamera(42,1,Math.max(radius/10000,.00001),radius*100)
        renderer.setPixelRatio(Math.min(window.devicePixelRatio,window.innerWidth<768?1.25:1.5))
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
        const motion=window.matchMedia('(prefers-reduced-motion: reduce)')
        const hologram=new THREE.MeshBasicMaterial({color:0x79e8ff,wireframe:true,transparent:true,opacity:.88})
        const original=new Map<import('three').Mesh,import('three').Material|import('three').Material[]>()
        const background=scene.background
        let intro=!motion.matches, frame=0, previous:View|undefined
        const started=performance.now()
        let last=started
        if(intro){
          scene.background=new THREE.Color(0x101c35)
          gltf.scene.traverse(o=>{
            const mesh=o as import('three').Mesh
            if(!mesh.isMesh||!mesh.material)return
            original.set(mesh,mesh.material)
            mesh.material=hologram
          })
          setRevealing(true)
        }
        function finishReveal(){
          if(!intro)return
          intro=false
          for(const [mesh,material] of original)mesh.material=material
          original.clear()
          scene.background=background
          setRevealing(false)
        }
        function stopMotion(){
          cancelAnimationFrame(frame)
          controls.autoRotate=false
          finishReveal()
          render()
        }
        function animate(now:number){
          if(now-last>=1000/30){
            const elapsed=now-started
            if(elapsed>=9000||motion.matches||document.hidden){stopMotion();return}
            if(elapsed>=1100)finishReveal()
            else if(intro)hologram.opacity=.88-Math.max(0,elapsed-650)/1100
            controls.autoRotate=true
            controls.update(Math.min((now-last)/1000,.065))
            render()
            last=now
          }
          frame=requestAnimationFrame(animate)
        }
        controls.autoRotateSpeed=.9
        const update=(v:View,w:boolean,t:boolean)=>{
          if(previous!==undefined)stopMotion()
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
        const visibility=()=>{if(document.hidden)stopMotion()}
        const contextLost=(event:Event)=>{
          event.preventDefault()
          cancelAnimationFrame(frame)
          setReady(false);setRevealing(false);setFailure(true);setState('Визуализаторът прекъсна. Можеш да заредиш същия модел отново.')
        }
        controls.addEventListener('change',render)
        controls.addEventListener('start',stopMotion)
        motion.addEventListener('change',stopMotion)
        document.addEventListener('visibilitychange',visibility)
        renderer.domElement.addEventListener('webglcontextlost',contextLost)
        const observer=new ResizeObserver(resize);observer.observe(host.current)
        api.current={update,reset:()=>{stopMotion();previous=undefined;update('iso',current.current.wire,current.current.textures)}}
        cleanup=()=>{
          api.current=null;observer.disconnect();cancelAnimationFrame(frame)
          controls.removeEventListener('change',render);controls.removeEventListener('start',stopMotion);controls.dispose()
          motion.removeEventListener('change',stopMotion);document.removeEventListener('visibilitychange',visibility)
          renderer.domElement.removeEventListener('webglcontextlost',contextLost)
          for(const [mesh,material] of original)mesh.material=material
          hologram.dispose();disposeModel(gltf.scene,maps.values());preview.dispose();releaseRenderer()
        }
        resize();update(current.current.view,current.current.wire,current.current.textures)
        if(intro&&!document.hidden)frame=requestAnimationFrame(animate)
        else finishReveal()
        setReady(true);setState('')
      }catch{if(!disposed){cleanup();cleanup=()=>{};setRevealing(false);setState('GLB моделът не можа да се зареди.');setFailure(true);setReady(false)}}
    }
    void load()
    return()=>{disposed=true;controller.abort();cleanup()}
  },[loadPreview,revision])
  useEffect(()=>{
    const onKey=(e:KeyboardEvent)=>{if(e.key==='Escape')setExpanded(false)}
    window.addEventListener('keydown',onKey);return()=>window.removeEventListener('keydown',onKey)
  },[])
  return <section className={expanded?'fixed inset-0 z-50 flex flex-col gap-3 bg-white p-4':'space-y-3'}>
    <div className={expanded?'relative min-h-0 flex-1 overflow-hidden rounded-xl':'relative h-[320px] overflow-hidden rounded-xl bg-[#ebe8f6] lg:h-[480px]'}>
      <div ref={host} className="absolute inset-0" aria-label="Интерактивен 3D модел"/>
      {!ready&&<HolographicStage title={state} quiet={failure} onRetry={failure?()=>{
        setFailure(false);setState('Зареждаме GLB модела');setRevision(n=>n+1)
      }:undefined}/>}
      {revealing&&<div className={styles.reveal} aria-hidden="true"/>}
    </div>
    {ready&&<p role="status" className="sr-only">Моделът е готов за интерактивен преглед.</p>}
    <div className="flex flex-wrap items-center gap-2">
      {(['iso','front','side','top'] as const).map(v=><button type="button" className={button+(view===v?' border-gold bg-[#f7f2ff] text-gold':'')} key={v} disabled={!ready} aria-pressed={view===v} onClick={()=>setView(v)}>{({iso:'Изометричен',front:'Отпред',side:'Отстрани',top:'Отгоре'})[v]}</button>)}
      <button type="button" className={button} disabled={!ready} onClick={()=>{setView('iso');api.current?.reset()}}>Центрирай</button>
      <label className="text-sm"><input type="checkbox" checked={wire} disabled={!ready} onChange={e=>setWire(e.target.checked)}/> Wireframe</label>
      <label className="text-sm"><input type="checkbox" checked={textures} disabled={!ready} onChange={e=>setTextures(e.target.checked)}/> Текстури</label>
      <button type="button" className={button} onClick={()=>setExpanded(!expanded)}>{expanded?'Затвори':'Цял екран'}</button>
    </div>
    <p className="text-xs text-muted">Завъртане с плъзгане · мащабиране с колелцето или два пръста · преместване с десен бутон или два пръста.</p>
  </section>
}
