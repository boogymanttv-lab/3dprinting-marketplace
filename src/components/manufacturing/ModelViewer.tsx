'use client'

import { useEffect, useRef, useState } from 'react'
import { PREVIEWABLE } from '@/lib/manufacturing/spec'

export type ViewerSource = { file: File } | { fileId: string }
export interface ModelSize { x: number; y: number; z: number }

/** Interactive 3D preview (drag = rotate, wheel = zoom) of STL, OBJ and 3MF, rendered in the browser with three.js (free, loaded only when a model is shown).
 *  STEP has no browser preview: the file is still stored and downloadable by the buyer and the matched manufacturers. The measured bounding box is reported in model units (millimetres for most CAD exports). */
export function ModelViewer({ source, ext, onSize }: { source: ViewerSource; ext?: string; onSize?: (size: ModelSize) => void }) {
  const host = useRef<HTMLDivElement>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'error' | 'nopreview'>('loading')
  const key = 'file' in source ? `${source.file.name}:${source.file.size}:${source.file.lastModified}` : source.fileId

  useEffect(() => {
    let disposed = false; let cleanup = () => {}
    ;(async () => {
      try {
        let kind = ext; let buffer: ArrayBuffer
        if ('file' in source) { kind = source.file.name.split('.').pop()?.toLowerCase(); buffer = await source.file.arrayBuffer() } else {
          const meta = await fetch(`/api/manufacturing/files/${source.fileId}`, { cache: 'no-store' }).then(r => (r.ok ? r.json() : null))
          if (!meta) throw new Error('meta')
          kind = meta.ext; buffer = await fetch(meta.url).then(r => r.arrayBuffer())
        }
        if (disposed) return
        if (!kind || !PREVIEWABLE.has(kind)) { setState('nopreview'); return }
        const THREE = await import('three')
        const { OrbitControls } = await import('three/examples/jsm/controls/OrbitControls.js')
        let object: import('three').Object3D
        if (kind === 'stl') {
          const { STLLoader } = await import('three/examples/jsm/loaders/STLLoader.js')
          const geometry = new STLLoader().parse(buffer); geometry.computeVertexNormals()
          object = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: 0x9aa3ad, roughness: 0.55, metalness: 0.1 }))
        } else if (kind === 'obj') {
          const { OBJLoader } = await import('three/examples/jsm/loaders/OBJLoader.js')
          object = new OBJLoader().parse(new TextDecoder().decode(buffer))
          object.traverse(o => { if ((o as import('three').Mesh).isMesh) (o as import('three').Mesh).material = new THREE.MeshStandardMaterial({ color: 0x9aa3ad, roughness: 0.55, metalness: 0.1 }) })
        } else {
          const { ThreeMFLoader } = await import('three/examples/jsm/loaders/3MFLoader.js')
          object = new ThreeMFLoader().parse(buffer)
        }
        if (disposed || !host.current) return
        const box = new THREE.Box3().setFromObject(object); const size = box.getSize(new THREE.Vector3()); const center = box.getCenter(new THREE.Vector3())
        if (!Number.isFinite(size.x + size.y + size.z) || size.length() === 0) throw new Error('empty')
        onSize?.({ x: size.x, y: size.y, z: size.z })
        const holder = new THREE.Group(); holder.add(object); object.position.sub(center)
        const scene = new THREE.Scene(); scene.add(holder)
        scene.add(new THREE.AmbientLight(0xffffff, 1.1)); const sun = new THREE.DirectionalLight(0xffffff, 2.2); sun.position.set(1, 2, 3); scene.add(sun)
        const camera = new THREE.PerspectiveCamera(40, 1, 0.01, 100000); const radius = size.length() * 0.9
        camera.position.set(radius, radius * 0.8, radius)
        const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }); renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5))
        host.current.replaceChildren(renderer.domElement)
        const controls = new OrbitControls(camera, renderer.domElement)
        const render = () => renderer.render(scene, camera)
        controls.addEventListener('change', render)
        const resize = () => { const w = host.current?.clientWidth || 300; const h = host.current?.clientHeight || 300; renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); render() }
        const ro = new ResizeObserver(resize); ro.observe(host.current); resize()
        cleanup = () => { ro.disconnect(); controls.removeEventListener('change', render); controls.dispose(); renderer.dispose(); scene.traverse(o => { const m = o as import('three').Mesh; m.geometry?.dispose?.(); const materials = Array.isArray(m.material) ? m.material : [m.material]; for (const material of materials) material?.dispose?.() }) }
        setState('ready')
      } catch { if (!disposed) setState('error') }
    })()
    return () => { disposed = true; cleanup() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  return (
    <div className="relative aspect-[4/3] w-full overflow-hidden rounded-xl border border-line bg-subtle">
      <div ref={host} className="absolute inset-0 touch-none" aria-label="3D преглед на модела" role="img" />
      {state !== 'ready' && (
        <p className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-muted">
          {state === 'loading' ? 'Зареждане на модела…' : state === 'nopreview' ? 'За този формат няма преглед в браузъра. Файлът е качен и производителите могат да го изтеглят.' : 'Моделът не може да бъде показан. Файлът пак може да бъде използван.'}
        </p>
      )}
    </div>
  )
}
