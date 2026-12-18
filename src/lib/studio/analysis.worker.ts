import { analyzeTriangles, parseTriangles } from './geometry'
self.onmessage = (e: MessageEvent<{buffer?:ArrayBuffer;ext?:string;triangles?:Float32Array}>) => {
  try {
    const t=e.data.triangles??parseTriangles(e.data.buffer!,e.data.ext!)
    self.postMessage({analysis:analyzeTriangles(t)})
  } catch (error) { self.postMessage({error:error instanceof Error?error.message:'Анализът е неуспешен.'}) }
}
