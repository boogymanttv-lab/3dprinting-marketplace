'use client'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { MESHY_MODELS } from '@/lib/studio/meshy-options'
type Settings={credit_unit_cost_micros:number|null;enabled:boolean;budget_cents:number;daily_cents:number;monthly_cents:number;price_cents:number|null;provider_cost_cents:number|null;
  allowed_modes:string[];allowed_models:string[];user_daily_limit:number;max_concurrent:number}
type Op={id:string;owner_id:string;mode:string|null;tier:string|null;promptLength:number|null;provider_error_code:string|null;provider_error_type:string|null;payment:string;refund:string|null;budgetState:string;state:string;provider_progress:number|null;price_cents:number|null;cost_cents:number|null;reserved_cents:number|null;
  consumed_credits:number|null;administrative:boolean;actual_cost_micros:number|null;provider_task:string|null;created_at:string}
type Usage={counts:Record<string,number>;reserved_cents:number;consumed_credits:number;unknown:number}
const field='mt-1 w-full rounded-xl border border-line bg-white px-3 py-2 text-sm focus:border-gold focus:outline-none'
export default function StudioAdmin({settings,operations,usage,legacy}:{settings:Settings|null;operations:Op[];usage:Usage|null;legacy:{id:string;title:string;moderation:string}[]}){
  const [s,setS]=useState<Settings>(settings??{credit_unit_cost_micros:null,enabled:false,budget_cents:0,daily_cents:0,monthly_cents:0,price_cents:null,
    provider_cost_cents:null,allowed_modes:['text','image'],allowed_models:['meshy-7.5'],user_daily_limit:0,max_concurrent:0})
  const [msg,setMsg]=useState(''),router=useRouter()
  async function save(){
    const r=await fetch('/api/admin/studio',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(s)})
    setMsg(r.ok?'Настройките са запазени.':'Промяната е отказана. Провери лимитите и моделите.');if(r.ok)router.refresh()
  }
  async function moderate(id:string,state:string){
    const r=await fetch('/api/admin/studio',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'moderate',id,state})})
    setMsg(r.ok?'Модерацията е запазена.':'Модерацията е отказана.');if(r.ok)router.refresh()
  }
  function toggle(key:'allowed_modes'|'allowed_models',v:string,checked:boolean){
    setS({...s,[key]:checked?[...s[key],v]:s[key].filter(x=>x!==v)})
  }
  return <section className="space-y-5">
    <div><h2 className="text-xl font-semibold">Доставчик и бюджет</h2>
      <p className="mt-1 text-sm text-muted">Генерирането изисква отделен сървърен флаг и валиден API ключ. Потребителско таксуване не се активира от този панел.</p></div>
    <form className="space-y-5 rounded-2xl border border-line bg-white p-5 shadow-sm" onSubmit={e=>{e.preventDefault();void save()}}>
      <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" className="accent-[#6332ce]" checked={s.enabled} onChange={e=>setS({...s,enabled:e.target.checked})}/> Разреши конфигурацията</label>
      <fieldset className="space-y-2"><legend className="mb-2 text-sm font-semibold">Режими</legend><div className="flex flex-wrap gap-4">{(['text','image'] as const).map(m=><label key={m} className="text-sm"><input type="checkbox" className="accent-[#6332ce]" checked={s.allowed_modes.includes(m)} onChange={e=>toggle('allowed_modes',m,e.target.checked)}/> {m==='text'?'Текст':'Изображение'}</label>)}</div></fieldset>
      <fieldset><legend className="mb-2 text-sm font-semibold">Доставчически модели</legend><div className="flex flex-wrap gap-3">{MESHY_MODELS.map(m=><label key={m} className="rounded-lg border border-line px-3 py-2 text-sm"><input type="checkbox" className="accent-[#6332ce]" checked={s.allowed_models.includes(m)} onChange={e=>toggle('allowed_models',m,e.target.checked)}/> {m}</label>)}</div></fieldset>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {([['budget_cents','Общ бюджет, евроцентове'],['daily_cents','Дневен бюджет, евроцентове'],['monthly_cents','Месечен бюджет, евроцентове'],
        ['credit_unit_cost_micros','Потвърдена цена на кредит, микро EUR'],['provider_cost_cents','Максимален прогнозен разход на задача, евроцентове'],['price_cents','Бъдеща цена за потребителя, евроцентове'],
        ['user_daily_limit','Задачи на потребител дневно'],['max_concurrent','Едновременни задачи']] as const).map(([k,l])=><label key={k} className="block text-sm font-medium">{l}
          <input className={field} type="number" min={0} value={s[k]??''} onChange={e=>setS({...s,[k]:e.target.value===''?null:Number(e.target.value)})}/></label>)}
      </div>
      <p className="text-sm text-muted">Прогнозният разход трябва да покрива най-скъпата разрешена комбинация. Резервациите остават отчетени до ръчно сверяване.</p>
      <button className="rounded-xl bg-gold px-5 py-3 text-sm font-semibold text-white">Запази настройките</button><p role="status" className="text-sm">{msg}</p>
    </form>
    <section className="space-y-3 rounded-2xl border border-line bg-white p-5 shadow-sm"><h2 className="text-xl font-semibold">Използване</h2>
      {usage?<><p className="text-sm">Чакащи {usage.counts.reserved??0} · Активни {usage.counts.running??0} · Успешни {usage.counts.succeeded??0} · Неуспешни/отменени {usage.counts.failed??0}</p>
        <p className="text-sm">Резервиран прогнозен разход {usage.reserved_cents} ct · отчетени Meshy кредити {usage.consumed_credits} · Неясни {usage.unknown}</p>
        <p className="text-sm text-muted">Разходът по операции се изчислява от отчетените кредити и потвърдената единична цена; при липса остава неизвестен.</p></>:<p>Агрегатите са недостъпни.</p>}
    </section>
    <section className="space-y-3 rounded-2xl border border-line bg-white p-5 shadow-sm"><h2 className="text-xl font-semibold">Последни операции</h2>{operations.map(o=><details key={o.id} className="rounded-lg bg-subtle p-3 text-sm">
      <summary className="cursor-pointer">{o.administrative?'Административна генерация · ':''}{o.state} · {o.tier??'—'} · {o.provider_progress??'—'}%</summary>
      <div className="mt-2 grid gap-1 break-all sm:grid-cols-2">
        <span>Операция {o.id}</span><span>Потребител {o.owner_id}</span><span>Дата {o.created_at}</span>
        <span>Тип {o.mode??'—'} · знаци {o.promptLength??'—'}</span><span>Код {o.provider_error_code??'—'} · {o.provider_error_type??'—'}</span>
        <span>Плащане {o.payment} · възстановяване {o.refund??'—'}</span><span>Резерв {o.reserved_cents??'—'} ct · {o.budgetState}</span>
        <span>Кредити {o.consumed_credits??'—'} · разход {o.actual_cost_micros==null?'—':(o.actual_cost_micros/1000000).toFixed(6)+' EUR'}</span>
        {o.state==='running'&&!o.provider_task&&<span>Изисква сверяване</span>}
      </div>
    </details>)}</section>
    <section className="space-y-3 rounded-2xl border border-line bg-white p-5 shadow-sm"><h2 className="text-xl font-semibold">Модерация на запазени проекти</h2>{legacy.map(p=><div key={p.id} className="flex flex-wrap items-center gap-3 rounded-lg bg-subtle p-3 text-sm"><span className="flex-1">{p.title} · {p.moderation}</span>
      {(['approved','rejected'] as const).map(state=><button key={state} className="rounded-lg border border-line bg-white px-3 py-2 hover:border-gold" onClick={()=>void moderate(p.id,state)}>{state==='approved'?'Одобри':'Откажи'}</button>)}</div>)}</section>
  </section>
}
