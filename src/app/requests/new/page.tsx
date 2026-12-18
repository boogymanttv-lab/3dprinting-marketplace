import { manufacturingEnabled } from '@/lib/manufacturing/spec'
import { studioContext,UUID } from '@/lib/studio/server'
import LegacyRequestForm from './LegacyRequestForm'
import { Configurator,type StudioRequest } from './Configurator'

export default async function NewRequestPage({searchParams}:{searchParams:Promise<{studio?:string}>}) {
  if(!manufacturingEnabled())return <LegacyRequestForm />
  const {studio:id}=await searchParams
  let studio:StudioRequest|undefined
  if(id&&UUID.test(id)){
    const c=await studioContext()
    if(c){
      const {data}=await c.admin.from('studio_projects').select('id,title,description,settings,ext').eq('id',id).eq('owner_id',c.user.id).eq('state','ready').in('ext',['stl','obj','3mf','step','stp']).maybeSingle()
      if(data)studio=data as StudioRequest
    }
  }
  return <Configurator studio={studio} />
}
