import type { Point } from './geometry'
export type Shape = 'plaque'|'keychain'|'box'|'cylinder'
export type ShapeOptions = { shape:Shape; width:number; height:number; thickness:number; text:string }
export function makeShape(o: ShapeOptions, mask?: Uint8Array): Float32Array {
  if(![o.width,o.height,o.thickness].every(n=>Number.isFinite(n)&&n>=2&&n<=250)) throw new Error('Размерите трябва да са между 2 и 250 mm.')
  const nx=100, ny=50, dx=o.width/nx, dy=o.height/ny
  const grid=new Uint8Array(nx*ny), data:number[]=[]
  for(let y=0;y<ny;y++)for(let x=0;x<nx;x++){
    const u=(x+.5)/nx,v=(y+.5)/ny
    const inside=o.shape==='cylinder'?((u-.5)*2)**2+((v-.5)*2)**2<=1:
      o.shape==='keychain'?((u-.5)*2)**8+((v-.5)*2)**8<=1 && ((u-.13)*o.width)**2+((v-.5)*o.height)**2>Math.min(o.height*.15,3)**2:true
    if(inside)grid[y*nx+x]=1+(o.shape==='plaque'||o.shape==='keychain' ? (mask?.[y*nx+x]?1:0):0)
  }
  const quad=(a:Point,b:Point,c:Point,d:Point)=>data.push(...a,...b,...c,...a,...c,...d)
  const at=(x:number,y:number)=>x<0||y<0||x>=nx||y>=ny?0:grid[y*nx+x]
  const z=(n:number)=>n===0?0:n===1?o.thickness:o.thickness+Math.min(1.2,o.thickness*.5)
  for(let y=0;y<ny;y++)for(let x=0;x<nx;x++){
    const h=at(x,y); if(!h)continue
    const x0=x*dx,x1=(x+1)*dx,y0=y*dy,y1=(y+1)*dy,top=z(h)
    quad([x0,y0,top],[x1,y0,top],[x1,y1,top],[x0,y1,top])
    quad([x0,y1,0],[x1,y1,0],[x1,y0,0],[x0,y0,0])
    for(let k=1;k<=h;k++){
      const lo=z(k-1),hi=z(k)
      if(at(x,y-1)<k)quad([x0,y0,lo],[x1,y0,lo],[x1,y0,hi],[x0,y0,hi])
      if(at(x+1,y)<k)quad([x1,y0,lo],[x1,y1,lo],[x1,y1,hi],[x1,y0,hi])
      if(at(x,y+1)<k)quad([x1,y1,lo],[x0,y1,lo],[x0,y1,hi],[x1,y1,hi])
      if(at(x-1,y)<k)quad([x0,y1,lo],[x0,y0,lo],[x0,y0,hi],[x0,y1,hi])
    }
  }
  return new Float32Array(data)
}
export function textMask(text:string, keychain:boolean): Uint8Array {
  const c=document.createElement('canvas');c.width=100;c.height=50
  const ctx=c.getContext('2d'); if(!ctx)return new Uint8Array(5000)
  ctx.fillStyle='#fff';ctx.fillRect(0,0,100,50);ctx.fillStyle='#000';ctx.textAlign='center';ctx.textBaseline='middle'
  const value=text.trim().slice(0,24), available=keychain?66:88
  let size=25;ctx.font='bold '+size+'px sans-serif'
  while(ctx.measureText(value).width>available && size>5){size--;ctx.font='bold '+size+'px sans-serif'}
  ctx.fillText(value,keychain?62:50,25,available)
  const pixels=ctx.getImageData(0,0,100,50).data, mask=new Uint8Array(5000)
  for(let y=0;y<50;y++)for(let x=0;x<100;x++)mask[(49-y)*100+x]=pixels[(y*100+x)*4]<110?1:0
  return mask
}
