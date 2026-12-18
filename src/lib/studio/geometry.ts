export const MAX_TRIANGLES = 100_000
export type Point = [number, number, number]
export type Analysis = { dimensions: {x:number;y:number;z:number}; vertices:number; triangles:number; openEdges:number; nonManifoldEdges:number; degenerate:number; volumeMm3:number|null }
const valid = (n: number) => Number.isFinite(n) && Math.abs(n) <= 1_000_000

// STL and OBJ are interpreted in millimetres. OBJ has no intrinsic unit.
export function parseTriangles(buffer: ArrayBuffer, ext: string): Float32Array {
  const view = new DataView(buffer)
  const out: number[] = []
  const add = (...n: number[]) => {
    if (n.length !== 9 || !n.every(valid) || out.length >= MAX_TRIANGLES*9) throw new Error('Геометрията надвишава допустимите граници.')
    out.push(...n)
  }
  if (ext === 'stl' && buffer.byteLength >= 84 && 84 + 50*view.getUint32(80,true) === buffer.byteLength) {
    const count = view.getUint32(80,true)
    if (count > MAX_TRIANGLES) throw new Error('Твърде много полигони за локален анализ.')
    for (let i=0;i<count;i++) {
      const o=84+i*50+12
      add(...Array.from({length:9},(_,j)=>view.getFloat32(o+j*4,true)))
    }
  } else {
    if (buffer.byteLength > 8*1024*1024) throw new Error('Текстовият модел е твърде голям за анализ.')
    const text = new TextDecoder().decode(buffer)
    if (ext === 'stl') {
      let face: number[] = []
      for (const line of text.split(/\r?\n/)) {
        const m = /^\s*vertex\s+(\S+)\s+(\S+)\s+(\S+)/i.exec(line)
        if (m) { face.push(Number(m[1]),Number(m[2]),Number(m[3])); if(face.length===9){add(...face);face=[]} }
      }
      if (face.length) throw new Error('Непълен STL триъгълник.')
    } else if (ext === 'obj') {
      const vertices: Point[] = []
      for (const line of text.split(/\r?\n/)) {
        const parts = line.trim().split(/\s+/)
        if(parts[0] === 'v') {
          const p = parts.slice(1,4).map(Number)
          if(p.length!==3 || !p.every(valid) || vertices.length>=MAX_TRIANGLES*3) throw new Error('Невалиден OBJ връх.')
          vertices.push(p as Point)
        } else if(parts[0] === 'f') {
          if(parts.length<4 || parts.length>33) throw new Error('Неподдържан OBJ полигон.')
          const face=parts.slice(1).map(s=>{const i=Number(s.split('/')[0]); return vertices[i>0?i-1:vertices.length+i]})
          if(face.some(p=>!p)) throw new Error('Невалиден OBJ индекс.')
          for(let i=1;i<face.length-1;i++) add(...face[0],...face[i],...face[i+1])
        }
      }
    } else throw new Error('Поддържат се STL и OBJ за локален анализ.')
  }
  if (!out.length) throw new Error('Няма разпознати триъгълници.')
  return new Float32Array(out)
}
export function analyzeTriangles(t: Float32Array): Analysis {
  if(!t.length || t.length%9 || t.length/9>MAX_TRIANGLES) throw new Error('Невалидна геометрия.')
  const min=[Infinity,Infinity,Infinity], max=[-Infinity,-Infinity,-Infinity]
  const vertices=new Map<string,number>(), edges=new Map<string,{n:number;balance:number}>()
  let volume=0, degenerate=0
  for(let i=0;i<t.length;i+=9) {
    const p=[Array.from(t.slice(i,i+3)),Array.from(t.slice(i+3,i+6)),Array.from(t.slice(i+6,i+9))]
    if(!p.flat().every(valid)) throw new Error('Невалидни координати.')
    const ids=p.map(v=>{
      v.forEach((n,j)=>{min[j]=Math.min(min[j],n);max[j]=Math.max(max[j],n)})
      const key=v.map(n=>Math.round(n*10000)).join(',')
      if(!vertices.has(key)) vertices.set(key,vertices.size)
      return vertices.get(key)!
    })
    const [a,b,c]=p
    const u=b.map((n,j)=>n-a[j]), v=c.map((n,j)=>n-a[j])
    const cross=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]]
    if(Math.hypot(...cross)<1e-10 || new Set(ids).size<3){degenerate++;continue}
    volume+=(a[0]*(b[1]*c[2]-b[2]*c[1])+a[1]*(b[2]*c[0]-b[0]*c[2])+a[2]*(b[0]*c[1]-b[1]*c[0]))/6
    for(let j=0;j<3;j++){
      const x=ids[j], y=ids[(j+1)%3], k=Math.min(x,y)+':'+Math.max(x,y)
      const e=edges.get(k)??{n:0,balance:0};e.n++;e.balance+=x<y?1:-1;edges.set(k,e)
    }
  }
  let openEdges=0,nonManifoldEdges=0, inconsistent=0
  for(const e of edges.values()){if(e.n===1)openEdges++;else if(e.n!==2)nonManifoldEdges++;else if(e.balance!==0)inconsistent++}
  return {dimensions:{x:max[0]-min[0],y:max[1]-min[1],z:max[2]-min[2]},vertices:vertices.size,
    triangles:t.length/9,openEdges,nonManifoldEdges:nonManifoldEdges+inconsistent,degenerate,
    volumeMm3:openEdges||nonManifoldEdges||inconsistent||degenerate?null:Math.abs(volume)}
}
export function exportStl(t: Float32Array): ArrayBuffer {
  const count=t.length/9, buf=new ArrayBuffer(84+50*count), d=new DataView(buf)
  d.setUint32(80,count,true)
  for(let i=0;i<count;i++){
    const a=Array.from(t.slice(i*9,i*9+3)), b=Array.from(t.slice(i*9+3,i*9+6)), c=Array.from(t.slice(i*9+6,i*9+9))
    const u=b.map((n,j)=>n-a[j]),v=c.map((n,j)=>n-a[j])
    const n=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]], len=Math.hypot(...n)||1
    const off=84+i*50
    n.forEach((x,j)=>d.setFloat32(off+j*4,x/len,true))
    for(let j=0;j<9;j++)d.setFloat32(off+12+j*4,t[i*9+j],true)
  }
  return buf
}
