// Synthetic unit cube, used only by local visual/regression tests.
export function cubeGlb(){
  const positions=new Float32Array([-1,-1,-1, 1,-1,-1, 1,1,-1, -1,1,-1, -1,-1,1, 1,-1,1, 1,1,1, -1,1,1])
  const indices=new Uint16Array([0,2,1,0,3,2,4,5,6,4,6,7,0,1,5,0,5,4,3,7,6,3,6,2,0,4,7,0,7,3,1,2,6,1,6,5])
  const bin=Buffer.concat([Buffer.from(positions.buffer),Buffer.from(indices.buffer)])
  const json=Buffer.from(JSON.stringify({asset:{version:'2.0'},scene:0,scenes:[{nodes:[0]}],nodes:[{mesh:0}],
    meshes:[{primitives:[{attributes:{POSITION:0},indices:1,material:0}]}],
    materials:[{pbrMetallicRoughness:{baseColorFactor:[0.65,0.42,0.15,1],metallicFactor:0,roughnessFactor:0.6},doubleSided:true}],
    buffers:[{byteLength:bin.length}],bufferViews:[{buffer:0,byteOffset:0,byteLength:positions.byteLength},{buffer:0,byteOffset:positions.byteLength,byteLength:indices.byteLength}],
    accessors:[{bufferView:0,componentType:5126,count:8,type:'VEC3',min:[-1,-1,-1],max:[1,1,1]},{bufferView:1,componentType:5123,count:36,type:'SCALAR'}]}))
  const padded=Buffer.concat([json,Buffer.alloc((4-json.length%4)%4,0x20)])
  const header=Buffer.alloc(20),chunk=Buffer.alloc(8)
  header.writeUInt32LE(0x46546c67,0);header.writeUInt32LE(2,4);header.writeUInt32LE(28+padded.length+bin.length,8)
  header.writeUInt32LE(padded.length,12);header.writeUInt32LE(0x4e4f534a,16)
  chunk.writeUInt32LE(bin.length,0);chunk.writeUInt32LE(0x004e4942,4)
  return Buffer.concat([header,padded,chunk,bin])
}
