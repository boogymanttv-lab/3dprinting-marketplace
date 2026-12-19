export const MESHY_MODELS = ['meshy-7.5','meshy-7.1'] as const
export const MESHY_FORMATS = ['glb','obj','fbx','stl','usdz','3mf'] as const
export type MeshyModel = typeof MESHY_MODELS[number]
export type MeshyFormat = typeof MESHY_FORMATS[number]
export type MeshyOptions = { model:MeshyModel; texture:boolean; textureResolution?:'2k'|'4k'|'8k'; resolution:'standard'|'2k'|'4k'; formats:MeshyFormat[] }
export const DEFAULT_MESHY_OPTIONS:MeshyOptions = {model:'meshy-7.5',texture:true,textureResolution:'2k',resolution:'standard',formats:['glb']}
export function parseMeshyOptions(value:unknown):MeshyOptions|null {
  if(!value||typeof value!=='object')return null
  const b=value as Record<string,unknown>
  if(!MESHY_MODELS.includes(b.model as MeshyModel)||typeof b.texture!=='boolean'||
    !['2k','4k','8k'].includes(String(b.textureResolution??'2k'))||!['standard','2k','4k'].includes(String(b.resolution))||!Array.isArray(b.formats)||
    !b.formats.length||b.formats.length>6||!b.formats.includes('glb')||
    !b.formats.every(f=>MESHY_FORMATS.includes(f as MeshyFormat))||new Set(b.formats).size!==b.formats.length)return null
  return {model:b.model as MeshyModel,texture:b.texture,textureResolution:(b.textureResolution??'2k') as MeshyOptions['textureResolution'],resolution:b.resolution as MeshyOptions['resolution'],formats:b.formats as MeshyFormat[]}
}
