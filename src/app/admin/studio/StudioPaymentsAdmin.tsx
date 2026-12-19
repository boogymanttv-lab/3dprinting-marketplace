'use client'
import { useState } from 'react'
import { MESHY_MODELS } from '@/lib/studio/meshy-options'
type Tier={tier:string;label:string;enabled:boolean;price_cents:number|null;model:string;resolution:string;texture:boolean;texture_resolution:string;max_credits:number|null;cost_cents:number|null}
type Payment={id:string;label:string;price_cents:number;reserved_cents:number;max_credits:number;state:string;stripe_fee_cents:number|null;refunded_cents:number;refund_status:string|null;dispute_status:string|null;failure_code:string|null;operation_id:string|null;payment_intent_id:string|null;balance_transaction_id:string|null;created_at:string}
export default function StudioPaymentsAdmin({initial,history}:{initial:Tier[];history:Payment[]}){
  const [tiers,setTiers]=useState(initial),[payments,setPayments]=useState(history),[message,setMessage]=useState('')
  const field='mt-1 w-full rounded-lg border border-line bg-white px-3 py-2 text-sm focus:border-gold focus:outline-none'
  function edit(i:number,patch:Partial<Tier>){setTiers(ts=>ts.map((t,j)=>i===j?{...t,...patch}:t))}
  async function action(body:object){
    try{
      const r=await fetch('/api/admin/studio/payments',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
      const d=await r.json();if(!r.ok)throw Error(d.error??'Грешка')
      setMessage('Запазено.')
      const res=await fetch('/api/admin/studio/payments',{cache:'no-store'});if(res.ok){const v=await res.json();setTiers(v.tiers);setPayments(v.purchases)}
    }catch(e){setMessage((e as Error).message)}
  }
  return <section className="space-y-4 rounded-2xl border border-line bg-white p-5 shadow-sm"><h2 className="text-xl font-semibold">Тарифи и плащания за Studio</h2>
    <p className="text-sm text-muted">Цените изискват отделно одобрение. Активирането тук не включва плащанията или генерациите.</p>
    <div className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-3">{tiers.map((t,i)=><fieldset key={t.tier} className="space-y-3 rounded-xl border border-line bg-subtle p-4">
      <legend className="rounded-full bg-[#f0e9ff] px-3 py-1 text-sm font-semibold text-gold">{t.tier}</legend>
      <label className="block">Име <input className={field} value={t.label} onChange={e=>edit(i,{label:e.target.value})}/></label>
      {([['price_cents','Продажна цена, евроцентове'],['cost_cents','Максимална прогнозна себестойност, евроцентове'],['max_credits','Максимум доставчически кредити']] as const).map(([k,l])=>
        <label key={k} className="block">{l} <input className={field} type="number" min={1} value={t[k]??''} onChange={e=>edit(i,{[k]:e.target.value===''?null:Number(e.target.value)})}/></label>)}
      <label className="block">Meshy модел <select className={field} value={t.model} onChange={e=>edit(i,{model:e.target.value})}>{MESHY_MODELS.map(m=><option key={m}>{m}</option>)}</select></label>
      <label className="block">Геометрия <select className={field} value={t.resolution} onChange={e=>edit(i,{resolution:e.target.value})}>{['standard','2k','4k'].map(m=><option key={m}>{m}</option>)}</select></label>
      <label className="block">Качество на текстурите <select className={field} value={t.texture_resolution} onChange={e=>edit(i,{texture_resolution:e.target.value})}>{['2k','4k','8k'].map(m=><option key={m}>{m}</option>)}</select></label>
      <label className="block"><input type="checkbox" checked={t.texture} onChange={e=>edit(i,{texture:e.target.checked})}/> Текстури и PBR</label>
      <label className="block"><input type="checkbox" checked={t.enabled} onChange={e=>edit(i,{enabled:e.target.checked})}/> Активна тарифа</label>
      <button className="w-full rounded-xl bg-gold px-3 py-2 text-sm font-semibold text-white" onClick={()=>void action({action:'tier',...t})}>Запази тарифата</button>
    </fieldset>)}</div>
    <p role="status">{message}</p><h3 className="font-semibold">Последни 100 покупки</h3>
    {payments.map(p=><article key={p.id} className="space-y-2 rounded-xl border border-line p-3 text-sm">
      {p.label} · {p.price_cents} ct · {p.state} · Stripe такса {p.stripe_fee_cents??'непотвърдена'} · възстановени {p.refunded_cents} ct {p.dispute_status&&' · Оспорване: '+p.dispute_status}
      <div>Прогнозен резерв {p.reserved_cents} ct · лимит {p.max_credits} кредита {p.failure_code&&' · '+p.failure_code}</div>
      {['failed','paid'].includes(p.state)&&p.payment_intent_id&&<button className="rounded-lg border border-line px-3 py-2 text-sm" onClick={()=>{if(confirm('Потвърждаваш ли пълно възстановяване?'))void action({action:'refund',id:p.id})}}>Възстанови изцяло</button>}
    </article>)}
  </section>
}
