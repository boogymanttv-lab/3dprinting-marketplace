'use client'
import { useState, useRef } from 'react'
import { useRouter } from 'next/navigation'
type Grant={id:string;owner_id:string;shop_id:string|null;kind:string;config:Record<string,unknown>;starts_at:string;ends_at:string|null;reason:string;revoked_at:string|null}
type History={id:number;privilege_id:string;actor:string;action:string;created_at:string;reason:string}
const labels:Record<string,string>={plan:'Абонаментен план',listing_limit:'Лимит на обявите',commission:'Комисиона',ai:'AI генерации',ad:'Рекламна кампания'}
const field='w-full rounded border border-line bg-white px-3 py-2 text-sm'
const button='rounded border border-line px-3 py-2 text-sm font-medium hover:bg-subtle disabled:opacity-50'
export default function PrivilegeManager({privileges,history,initialOwner,timestamp,usage}:{privileges:Grant[];history:History[];initialOwner:string;timestamp:number;usage:Record<string,number>}){
 const router=useRouter()
 const [query,setQuery]=useState(''),[results,setResults]=useState<{id:string;email:string;name:string;shops:{id:string;name:string;paid:boolean}[]}[]>([])
 const [paidWarning,setPaidWarning]=useState(false)
 const draftId=useRef<string|null>(null)
 const [slot,setSlot]=useState('home_listings'),[listing,setListing]=useState(''),[adTitle,setAdTitle]=useState(''),[target,setTarget]=useState('')
 const [image,setImage]=useState<File|null>(null),[unlimited,setUnlimited]=useState(false)
 const [owner,setOwner]=useState(initialOwner),[shop,setShop]=useState(''),[kind,setKind]=useState('plan')
 const [value,setValue]=useState('build'),[count,setCount]=useState('1'),[daily,setDaily]=useState('1'),[monthly,setMonthly]=useState('30'),[budget,setBudget]=useState('100')
 const [tiers,setTiers]=useState(['standard']),[start,setStart]=useState(''),[end,setEnd]=useState(''),[reason,setReason]=useState('')
 const [editing,setEditing]=useState<string|null>(null),[filter,setFilter]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false)
 const config=()=>kind==='plan'?{plan:value}:kind==='listing_limit'?{limit:Number(value)}:kind==='commission'?{bps:Math.round(Number(value)*100)}:
   kind==='ad'?{campaign:value}:{count:unlimited?null:Number(count),daily:Number(daily),monthly:Number(monthly),budget_cents:Number(budget),tiers}
 async function submit(grant?:Grant){
   if(busy)return
   if(!confirm(grant?'Да се отнеме ли привилегията?':'Да се запише ли привилегията?'))return
   const revokeReason=grant?prompt('Основание за отнемане:',''):null
   if(grant&&(!revokeReason||revokeReason.trim().length<3||revokeReason.length>500))return
   setBusy(true);setMessage('')
   try{
    let campaign=value
    if(!grant&&kind==='ad'&&!editing){
      draftId.current??=crypto.randomUUID()
      const fd=new FormData()
      for(const [k,v] of Object.entries({id:draftId.current,shop,slot,listing,title:adTitle,target}))fd.set(k,v)
      if(image)fd.set('image',image)
      const draft=await fetch('/api/admin/privilege-ad-draft',{method:'POST',body:fd})
      if(!draft.ok)throw Error((await draft.json()).error??'Черновата не е създадена.')
      campaign=(await draft.json()).id
    }
    const body=grant?{owner:grant.owner_id,shop:grant.shop_id,kind:grant.kind,config:grant.config,start:grant.starts_at,end:grant.ends_at,reason:revokeReason,id:grant.id,revoke:true}:
     {owner,shop:shop||null,kind,config:kind==='ad'?{campaign}:config(),start:start?new Date(start).toISOString():new Date().toISOString(),end:end?new Date(end).toISOString():null,reason,id:editing}
    const r=await fetch('/api/admin/privileges',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
    if(!r.ok){const d=await r.json();throw Error(d.error)}
    draftId.current=null;setEditing(null);setReason('');setMessage('Промяната е записана.');router.refresh()
   }catch(e){setMessage((e as Error).message)}finally{setBusy(false)}
 }
 async function findOwner(){
   try{
     const r=await fetch('/api/admin/privileges/search?q='+encodeURIComponent(query))
     if(!r.ok)throw Error('Търсенето е недостъпно.')
     const d=await r.json();setResults(d.users);if(!d.users.length)setMessage('Няма намерени потребители.')
   }catch(e){setMessage((e as Error).message)}
 }
 function localInput(value:string){
   const d=new Date(value)
   return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16)
 }
 function edit(g:Grant){
   setEditing(g.id);setOwner(g.owner_id);setShop(g.shop_id??'');setKind(g.kind);setReason(g.reason)
   setStart(localInput(g.starts_at));setEnd(g.ends_at?localInput(g.ends_at):'')
   setValue(String(g.config.plan??g.config.limit??(typeof g.config.bps==='number'?g.config.bps/100:undefined)??g.config.campaign??''))
   if(g.kind==='ai'){setUnlimited(g.config.count===null);setCount(String(g.config.count??1));setDaily(String(g.config.daily));setMonthly(String(g.config.monthly));setBudget(String(g.config.budget_cents));setTiers(g.config.tiers as string[])}
   document.getElementById('privilege-form')?.scrollIntoView()
 }
 return <>
 <form id="privilege-form" className="space-y-3 rounded-lg border border-line bg-white p-4" onSubmit={e=>{e.preventDefault();void submit()}}>
 <h2 className="font-semibold">{editing?'Редактиране':'Нова привилегия'}</h2>
 <div className="flex flex-wrap gap-2"><input className="min-w-0 flex-1 rounded border border-line px-3 py-2" placeholder="Име, имейл или UID" value={query} onChange={e=>setQuery(e.target.value)}/>
 <button type="button" className={button} onClick={()=>void findOwner()}>Търси</button></div>
 {results.map(u=><div key={u.id} className="rounded border border-line p-2 text-sm"><button type="button" onClick={()=>{setOwner(u.id);setShop(u.shops[0]?.id??'');setPaidWarning(Boolean(u.shops[0]?.paid));setResults([])}}>{u.name||u.email} · {u.email}</button>
 {u.shops.map(sh=><button type="button" key={sh.id} className="ml-2 underline" onClick={()=>{setOwner(u.id);setShop(sh.id);setPaidWarning(sh.paid);setResults([])}}>{sh.name}</button>)}</div>)}
 {paidWarning&&<p role="alert" className="text-sm text-amber-800">Магазинът има Stripe абонамент. Периодичното таксуване продължава.</p>}
 <div className="grid gap-3 md:grid-cols-2">
 <label>UID на получателя<input required className={field} value={owner} onChange={e=>setOwner(e.target.value)}/></label>
 <label>UID на магазина<input required={kind!=='ai'} className={field} value={shop} onChange={e=>setShop(e.target.value)}/></label>
 <label>Тип<select className={field} value={kind} disabled={!!editing} onChange={e=>{setKind(e.target.value);setValue(e.target.value==='plan'?'build':'')}}>{Object.entries(labels).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
 {kind==='plan'?<label>План<select className={field} value={value} onChange={e=>setValue(e.target.value)}>{[['free','Free'],['build','Build'],['pro','Build Pro'],['business','Business']].map(([p,label])=><option key={p} value={p}>{label}</option>)}</select></label>:
 kind!=='ai'&&kind!=='ad'&&<label>{kind==='commission'?'Процент':kind==='ad'?'UID на подготвената рекламна кампания':'Лимит'}<input required className={field} value={value} onChange={e=>setValue(e.target.value)} type={kind==='ad'?'text':'number'} step={kind==='commission'?'0.01':'1'} min="0"/></label>}
 <label>Начало<input className={field} type="datetime-local" value={start} onChange={e=>setStart(e.target.value)}/></label>
 <label>Край<input className={field} type="datetime-local" required={kind==='ad'} value={end} onChange={e=>setEnd(e.target.value)}/></label>
 {kind==='ai'&&<label><input type="checkbox" checked={unlimited} onChange={e=>setUnlimited(e.target.checked)}/> Без общ лимит на броя</label>}
 {kind==='ai'&&(['count','daily','monthly','budget'] as const).map((k,i)=><label key={k}>{['Общ брой','Дневен лимит','Месечен лимит','Бюджет в евроцентове'][i]}<input required disabled={k==='count'&&unlimited} min="1" type="number" className={field} value={{count,daily,monthly,budget}[k]} onChange={e=>({count:setCount,daily:setDaily,monthly:setMonthly,budget:setBudget}[k])(e.target.value)}/></label>)}
 </div>
 {kind==='ai'&&<fieldset><legend>Тарифи</legend>{['standard','premium','ultra'].map(t=><label key={t} className="mr-3"><input type="checkbox" checked={tiers.includes(t)} onChange={e=>setTiers(e.target.checked?[...tiers,t]:tiers.filter(x=>x!==t))}/> {t}</label>)}</fieldset>}
 {kind==='ad'&&!editing&&<div className="space-y-3">
 <label>Позиция<select className={field} value={slot} onChange={e=>{setSlot(e.target.value);draftId.current=null}}>
 {['home_listings','home_shops','home_left','home_right','catalog_listings','catalog_banner','stores_shops'].map(x=><option key={x}>{x}</option>)}</select></label>
 <label>Заглавие<input required minLength={3} maxLength={80} className={field} value={adTitle} onChange={e=>setAdTitle(e.target.value)}/></label>
 {['home_listings','catalog_listings'].includes(slot)&&<label>UID на обявата<input required className={field} value={listing} onChange={e=>setListing(e.target.value)}/></label>}
 {['home_left','home_right','catalog_banner'].includes(slot)&&<><label>HTTPS адрес<input required type="url" className={field} value={target} onChange={e=>setTarget(e.target.value)}/></label>
 <label>Банер до 1 MB<input required type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>setImage(e.target.files?.[0]??null)}/></label></>}
 </div>}
 <label>Основание<input required minLength={3} maxLength={500} className={field} value={reason} onChange={e=>setReason(e.target.value)}/></label>
 <button disabled={busy} className={button}>Запази</button> {editing&&<button type="button" className={button} onClick={()=>setEditing(null)}>Отказ</button>}
 </form>
 {message&&<p role="status">{message}</p>}
 <input className={field} placeholder="Филтрирай по UID или тип" value={filter} onChange={e=>setFilter(e.target.value)}/>
 <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr>{['Получател','Тип','Период','Статус','Действия'].map(x=><th key={x} className="border-b p-2">{x}</th>)}</tr></thead>
 <tbody>{privileges.filter(g=>JSON.stringify(g).toLowerCase().includes(filter.toLowerCase())).map(g=>{
 const status=g.revoked_at?'Отнета':Date.parse(g.starts_at)>timestamp?'Предстояща':g.ends_at&&Date.parse(g.ends_at)<=timestamp?'Изтекла':g.kind==='ai'&&typeof g.config.count==='number'&&usage[g.id]!=null&&usage[g.id]>=g.config.count?'Изчерпана':'Активна'
 return <tr key={g.id} className="border-b border-line"><td className="p-2 break-all">{g.owner_id}</td><td className="p-2">{labels[g.kind]} · {JSON.stringify(g.config)}</td>
 <td className="p-2">{new Date(g.starts_at).toLocaleDateString('bg-BG')} – {g.ends_at?new Date(g.ends_at).toLocaleDateString('bg-BG'):'Безсрочно'}</td><td className="p-2">{status}</td>
 <td className="p-2">{!g.revoked_at&&<>{<button className={button} onClick={()=>edit(g)}>Редакция</button>} <button className={button} onClick={()=>void submit(g)}>Отнеми</button></>}</td></tr>
 })}</tbody></table></div>
 <details><summary className="cursor-pointer font-semibold">История на промените</summary>{history.map(h=><p key={h.id} className="border-b py-2 text-sm">{new Date(h.created_at).toLocaleString('bg-BG')} · {h.action} · {h.actor} · {h.privilege_id} · {h.reason}</p>)}</details>
 </>
}
