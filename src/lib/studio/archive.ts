// Check the central directory before passing a 3MF archive to the loader.
export function check3mf(buffer: ArrayBuffer) {
  const d=new DataView(buffer), n=d.byteLength
  let end=-1
  for(let i=n-22;i>=Math.max(0,n-65557);i--) if(d.getUint32(i,true)===0x06054b50 && i+22+d.getUint16(i+20,true)===n){end=i;break}
  if(end<0) throw new Error('Невалиден 3MF архив.')
  const count=d.getUint16(end+10,true), start=d.getUint32(end+16,true)
  if(count>2000 || count===65535 || start>=end) throw new Error('3MF архивът е твърде сложен.')
  let p=start,total=0
  for(let i=0;i<count;i++){
    if(p+46>end || d.getUint32(p,true)!==0x02014b50) throw new Error('Невалиден 3MF архив.')
    const compressed=d.getUint32(p+20,true), size=d.getUint32(p+24,true)
    total+=size
    if(total>32*1024*1024 || size>Math.max(1024,compressed*100))throw new Error('Разгънатият 3MF архив е твърде голям.')
    p+=46+d.getUint16(p+28,true)+d.getUint16(p+30,true)+d.getUint16(p+32,true)
  }
  if(p>end)throw new Error('Невалиден 3MF архив.')
}
