'use client'
import { useEffect,useRef,useState } from 'react'
import HolographicStage from './HolographicStage'
import styles from './holographic.module.css'
import { validateGlb } from '@/lib/studio/glb'
import { previewTextures } from '@/lib/studio/preview-textures'
import studioStyles from './studio-workspace.module.css'
import { Orbit,Hand,ZoomIn,Grid3X3,Sun,Image as ImageIcon,Layers,Maximize2,Scan,Box } from 'lucide-react'
import Image from 'next/image'
type View='iso'|'front'|'side'|'back'|'top'
export type ViewerInfo={polygons:number;views:Partial<Record<View,string>>}
type Options={grid:boolean;platform:boolean;light:number;background:number;tool:'orbit'|'pan'|'zoom'}
type Controls={update:(view:View,wire:boolean,textures:boolean,options:Options)=>void;reset:()=>void}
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
export default function MeshViewer({loadPreview,onInfo}:{loadPreview:(signal:AbortSignal)=>Promise<ArrayBuffer>;onInfo?:(info:ViewerInfo)=>void}){
  const host=useRef<HTMLDivElement>(null), api=useRef<Controls|null>(null)
  const compass=useRef<SVGSVGElement>(null)
  const [view,setView]=useState<View>('iso'),[wire,setWire]=useState(false),[textures,setTextures]=useState(true)
  const [expanded,setExpanded]=useState(false),[state,setState]=useState('Зареждаме GLB модела'),[ready,setReady]=useState(false)
  const [failure,setFailure]=useState(false),[revision,setRevision]=useState(0),[revealing,setRevealing]=useState(false)
  const [options,setOptions]=useState<Options>({grid:false,platform:true,light:1,background:0,tool:'orbit'})
  const [toolPanel,setToolPanel]=useState<'light'|'background'|'platform'|null>(null)
  const [views,setViews]=useState<ViewerInfo['views']>({})
  const current=useRef({view,wire,textures,options}),infoRef=useRef(onInfo)
  useEffect(()=>{infoRef.current=onInfo},[onInfo])
  useEffect(()=>{current.current={view,wire,textures,options};api.current?.update(view,wire,textures,options)},[view,wire,textures,options])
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
        try{renderer=new THREE.WebGLRenderer({antialias:true,alpha:true,powerPreference:'low-power'})}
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
        const scene=new THREE.Scene()
        const root=new THREE.Group(),box=new THREE.Box3().setFromObject(gltf.scene),center=box.getCenter(new THREE.Vector3()),size=box.getSize(new THREE.Vector3())
        const radius=size.length()/2
        if(!Number.isFinite(radius)||radius<=0)throw new Error('Невалидни размери.')
        root.add(gltf.scene);root.position.copy(center).multiplyScalar(-1);scene.add(root)
        const ambient=new THREE.HemisphereLight(0xffffff,0x81729c,2.1);scene.add(ambient)
        const light=new THREE.DirectionalLight(0xffffff,2.4);light.position.set(3,5,4);scene.add(light)
        const stage=new THREE.Group(),grid=new THREE.GridHelper(radius*8,24,0x5c4876,0x353047)
        const stageRadius=Math.max(size.x,size.z,radius*.4)*.75
        const disk=new THREE.Mesh(new THREE.CylinderGeometry(stageRadius,stageRadius,radius*.035,64),new THREE.MeshStandardMaterial({color:0x282337,roughness:.65}))
        const ring=new THREE.Mesh(new THREE.TorusGeometry(stageRadius*.99,radius*.009,8,80),new THREE.MeshBasicMaterial({color:0xb779ff}))
        ring.rotation.x=Math.PI/2;ring.position.y=radius*.02;stage.add(disk,ring);stage.position.y=-size.y/2-radius*.025;grid.position.y=stage.position.y-radius*.025
        scene.add(stage,grid)
        const disposeStage=()=>{disk.geometry.dispose();disk.material.dispose();ring.geometry.dispose();ring.material.dispose();grid.geometry.dispose();for(const m of Array.isArray(grid.material)?grid.material:[grid.material])m.dispose()}
        cleanup=()=>{disposeStage();disposeModel(gltf.scene);preview.dispose();releaseRenderer()}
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
        const render=()=>{
          renderer.render(scene,camera)
          if(compass.current){
            const inverse=camera.quaternion.clone().invert()
            for(const [name,axis] of [['x',new THREE.Vector3(1,0,0)],['y',new THREE.Vector3(0,1,0)],['z',new THREE.Vector3(0,0,1)]] as const){
              axis.applyQuaternion(inverse)
              const x=26+axis.x*17,y=26-axis.y*17
              const line=compass.current.querySelector('[data-axis="'+name+'"]')
              const label=compass.current.querySelector('[data-label="'+name+'"]')
              line?.setAttribute('x2',String(x));line?.setAttribute('y2',String(y))
              label?.setAttribute('x',String(x+2));label?.setAttribute('y',String(y-2))
            }
          }
        }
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
        const update=(v:View,w:boolean,t:boolean,opt:Options)=>{
          if(previous!==undefined)stopMotion()
          for(const [mat,map] of maps){mat.wireframe=w;mat.map=t?map:null;mat.needsUpdate=true}
          if(previous!==v){
            const d=radius*2.65
            camera.position.set(v==='front'||v==='back'||v==='top'?0:v==='side'?d:d*.8,v==='top'?d:v==='iso'?d*.65:0,v==='top'?.0001:v==='side'?0:v==='back'?-d:d)
            controls.target.set(0,0,0);controls.update();previous=v
          }
          stage.visible=opt.platform;grid.visible=opt.grid
          scene.background=opt.background===0?null:new THREE.Color([0x20202e,0x11131b,0x373047][opt.background]??0x20202e)
          light.intensity=2.4*opt.light;ambient.intensity=2.1*opt.light
          controls.mouseButtons.LEFT=opt.tool==='pan'?THREE.MOUSE.PAN:opt.tool==='zoom'?THREE.MOUSE.DOLLY:THREE.MOUSE.ROTATE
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
        api.current={update,reset:()=>{stopMotion();previous=undefined;update('iso',current.current.wire,current.current.textures,current.current.options)}}
        cleanup=()=>{
          api.current=null;observer.disconnect();cancelAnimationFrame(frame)
          controls.removeEventListener('change',render);controls.removeEventListener('start',stopMotion);controls.dispose()
          motion.removeEventListener('change',stopMotion);document.removeEventListener('visibilitychange',visibility)
          renderer.domElement.removeEventListener('webglcontextlost',contextLost)
          for(const [mesh,material] of original)mesh.material=material
          hologram.dispose();disposeStage();disposeModel(gltf.scene,maps.values());preview.dispose();releaseRenderer()
        }
        resize();update(current.current.view,current.current.wire,current.current.textures,current.current.options)
        let polygons=0
        gltf.scene.traverse(o=>{const m=o as import('three').Mesh;if(m.isMesh&&m.geometry)polygons+=(m.geometry.index?.count??m.geometry.getAttribute('position')?.count??0)/3})
        const captures:ViewerInfo['views']={}
        const thumb=document.createElement('canvas');thumb.width=144;thumb.height=96
        const ctx=thumb.getContext('2d')
        if(ctx&&!window.matchMedia('(prefers-reduced-motion: reduce)').matches){
          const originalPosition=camera.position.clone(),oldIntro=intro
          // Capture real geometry with original materials, without changing the saved asset.
          for(const [mesh,material] of original)mesh.material=material
          for(const [i,v] of (['iso','front','side','back','top'] as const).entries()){
            const d=radius*2.65
            camera.position.set(v==='side'?d:v==='iso'?d*.8:0,v==='top'?d:v==='iso'?d*.65:0,v==='back'?-d:v==='side'?0:v==='top'?.0001:d)
            camera.lookAt(0,0,0);renderer.render(scene,camera)
            ctx.drawImage(renderer.domElement,0,0,144,96)
            try{captures[v]=thumb.toDataURL('image/webp',.75)}catch{/* optional thumbnail */}
            if(i===4)break
          }
          camera.position.copy(originalPosition);camera.lookAt(0,0,0)
          if(oldIntro)for(const mesh of original.keys())mesh.material=hologram
        }
        setViews(captures);infoRef.current?.({polygons:Math.round(polygons),views:captures})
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
  return <section className={studioStyles.viewer+(expanded?' '+studioStyles.fullscreen:'')}>
    <div className="flex items-center justify-between gap-2">
      <h2 className="flex items-center gap-2 text-base font-semibold"><Box size={18} className="text-gold"/> Готов модел</h2>
      <button type="button" className={studioStyles.tool+' !w-auto !px-3 !flex-row'} onClick={()=>setExpanded(!expanded)}><Maximize2 size={15}/> {expanded?'Затвори':'Цял екран'}</button>
    </div>
    <div className={studioStyles.viewport}>
      <div ref={host} className={studioStyles.canvasHost} aria-label="Интерактивен 3D модел"/>
      {!ready&&<HolographicStage title={state} quiet={failure} onRetry={failure?()=>{
        setFailure(false);setState('Зареждаме GLB модела');setRevision(n=>n+1)
      }:undefined}/>}
      {ready&&<>
        <div className={studioStyles.tools}>
          {([{id:'orbit',label:'Орбита',Icon:Orbit},{id:'pan',label:'Панорама',Icon:Hand},{id:'zoom',label:'Зум',Icon:ZoomIn}] as const).map(({id,label,Icon})=><button type="button" key={id} className={studioStyles.tool} aria-pressed={options.tool===id} onClick={()=>setOptions(o=>({...o,tool:id}))}><Icon size={17}/>{label}</button>)}
          <button type="button" className={studioStyles.tool} aria-pressed={wire} onClick={()=>setWire(!wire)}><Box size={17}/>Мрежа</button>
          <button type="button" className={studioStyles.tool} aria-pressed={textures} onClick={()=>setTextures(!textures)}><Layers size={17}/>Текстури</button>
          <button type="button" className={studioStyles.tool} aria-pressed={toolPanel==='light'} onClick={()=>setToolPanel(toolPanel==='light'?null:'light')}><Sun size={17}/>Светлина</button>
          <button type="button" className={studioStyles.tool} aria-pressed={toolPanel==='background'} onClick={()=>setToolPanel(toolPanel==='background'?null:'background')}><ImageIcon size={17}/>Фон</button>
          <button type="button" className={studioStyles.tool} aria-pressed={toolPanel==='platform'} onClick={()=>setToolPanel(toolPanel==='platform'?null:'platform')}><Grid3X3 size={17}/>Сцена</button>
          <button type="button" className={studioStyles.tool} onClick={()=>{setView('iso');api.current?.reset()}}><Scan size={17}/>Център</button>
        </div>
        <svg ref={compass} className={studioStyles.compass} viewBox="0 0 52 52" aria-label="Ориентация XYZ">
          {(['x','y','z'] as const).map((a,i)=><g key={a} fill={['#f87989','#7bdd99','#82aaff'][i]} stroke={['#f87989','#7bdd99','#82aaff'][i]}>
            <line data-axis={a} x1="26" y1="26" x2="26" y2="26" strokeWidth="2"/><text data-label={a} x="26" y="26" fontSize="9" stroke="none">{a.toUpperCase()}</text>
          </g>)}
        </svg>
        {toolPanel&&<div className="absolute left-[62px] top-3 z-10 rounded-lg border border-[#454057] bg-[#242333] p-3 text-xs">
          {toolPanel==='light'?<label>Осветление<input type="range" min=".25" max="2" step=".25" value={options.light} onChange={e=>setOptions(o=>({...o,light:Number(e.target.value)}))}/></label>:
           toolPanel==='background'?<label>Фон<select value={options.background} onChange={e=>setOptions(o=>({...o,background:Number(e.target.value)}))}><option value={0}>Графит</option><option value={1}>Тъмен</option><option value={2}>Виолетов</option></select></label>:
           <><label className="block"><input type="checkbox" checked={options.grid} onChange={e=>setOptions(o=>({...o,grid:e.target.checked}))}/> Решетка</label>
           <label className="block"><input type="checkbox" checked={options.platform} onChange={e=>setOptions(o=>({...o,platform:e.target.checked}))}/> Платформа</label></>}
        </div>}
      </>}
      {revealing&&<div className={styles.reveal} aria-hidden="true"/>}
    </div>
    {ready&&<>
      <p role="status" className="sr-only">Моделът е готов за интерактивен преглед.</p>
      <div className={studioStyles.viewThumbs}>
        {(['iso','front','side','back','top'] as const).map(v=><button type="button" key={v} className={studioStyles.viewThumb+(view===v?' '+studioStyles.selected:'')} aria-pressed={view===v} onClick={()=>setView(v)}>
          {views[v]&&<Image unoptimized src={views[v]} width={144} height={96} alt="" className="w-full rounded"/>}{({iso:'Изо',front:'Отпред',side:'Страна',back:'Отзад',top:'Отгоре'})[v]}
        </button>)}
      </div>
      <div className="flex flex-wrap gap-3 text-xs text-muted">
        <label><input type="checkbox" checked={wire} onChange={e=>setWire(e.target.checked)}/> Wireframe</label>
        <label><input type="checkbox" checked={textures} onChange={e=>setTextures(e.target.checked)}/> Текстури</label>
      </div>
    </>}
  </section>
}
