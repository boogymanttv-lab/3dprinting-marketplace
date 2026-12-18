'use client'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
type Settings={enabled:boolean;budget_cents:number;daily_cents:number;monthly_cents:number;price_cents:number|null;provider_cost_cents:number|null}
type Op={id:string;state:string;provider_progress:number|null;price_cents:number|null;cost_cents:number|null;created_at:string}
export default function StudioAdmin({settings,projectCount,linkCount,operations,projects}:{settings:Settings|null;projectCount:number;linkCount:number;operations:Op[];projects:{id:string;title:string;moderation:string}[]}){
  const [s,setS]=useState<Settings>(settings??{enabled:false,budget_cents:0,daily_cents:0,monthly_cents:0,price_cents:null,provider_cost_cents:null})
  const [msg,setMsg]=useState(''),router=useRouter()
  async function send(b:object){
    const r=await fetch('/api/admin/studio',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b)})
    setMsg(r.ok?'Запазено.':'Промяната е отказана. Провери стойностите.');if(r.ok)router.refresh()
  }
  return <main className="space-y-6"><h1 className="text-2xl font-semibold">3D Studio</h1>
    <p>Проекти {projectCount} · Свързани заявки {linkCount}</p>
    <p>Meshy · текст и изображение към 3D. Генерирането остава изключено до отделна платежна интеграция и одобрение.</p>
    <form className="space-y-3" onSubmit={e=>{e.preventDefault();void send(s)}}>
      <label><input type="checkbox" checked={s.enabled} onChange={e=>setS({...s,enabled:e.target.checked})}/> Разрешена конфигурация на доставчика</label>
      {([['budget_cents','Общ бюджет'],['daily_cents','Дневен лимит'],['monthly_cents','Месечен лимит'],['price_cents','Цена'],['provider_cost_cents','Разход на доставчик']] as const).map(([k,l])=><label key={k} className="block">{l} (евроцентове)<input className="block rounded border p-2" type="number" min={0} value={s[k]??''} onChange={e=>setS({...s,[k]:e.target.value===''?null:Number(e.target.value)})}/></label>)}
      <button className="rounded border px-4 py-2">Запази</button>
    </form>
    <p role="status">{msg}</p>
    <h2 className="text-xl font-semibold">Последни операции</h2>
    {operations.map(o=><p key={o.id}>{o.state} · {o.provider_progress??'—'}% · цена {o.price_cents??'—'} ct · разход {o.cost_cents??'—'} ct</p>)}
    <h2 className="text-xl font-semibold">Модерация</h2>
    {projects.map(p=><div key={p.id}>{p.title} · {p.moderation} {(['approved','rejected'] as const).map(state=><button key={state} className="m-1 rounded border px-2" onClick={()=>void send({action:'moderate',id:p.id,state})}>{state==='approved'?'Одобри':'Откажи'}</button>)}</div>)}
  </main>
}
