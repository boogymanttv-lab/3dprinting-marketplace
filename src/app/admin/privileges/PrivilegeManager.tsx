'use client'
import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'

type Grant={id:string;owner_id:string;shop_id:string|null;kind:string;config:Record<string,unknown>;starts_at:string;ends_at:string|null;reason:string;revoked_at:string|null}
type History={id:number;privilege_id:string;actor:string;action:string;created_at:string;reason:string}
type Account={id:string;email:string;name:string;shops:{id:string;name:string;paid:boolean}[]}
const labels:Record<string,string>={plan:'Абонаментен план',listing_limit:'Лимит на обявите',commission:'Комисиона',ai:'AI генерации',ad:'Рекламна кампания'}
const field='w-full rounded border border-line bg-white px-3 py-2 text-sm'
const button='rounded border border-line px-3 py-2 text-sm font-medium hover:bg-subtle disabled:opacity-50'
const tierNames:Record<string,string>={standard:'Standard',premium:'Premium',ultra:'Ultra'}
function localInput(date:Date){
 return new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,16)
}
export default function PrivilegeManager({privileges,history,initialOwner,timestamp,usage,names,shopNames}:{
 privileges:Grant[];history:History[];initialOwner:string;timestamp:number;usage:Record<string,number>;names:Record<string,string>;shopNames:Record<string,string>
}){
 const router=useRouter()
 const [query,setQuery]=useState(''),[results,setResults]=useState<Account[]>([]),[account,setAccount]=useState<Account|null>(null)
 const [shop,setShop]=useState(''),[kind,setKind]=useState('plan'),[value,setValue]=useState('build')
 const [tiers,setTiers]=useState(['standard','premium','ultra']),[start,setStart]=useState(''),[end,setEnd]=useState(''),[forever,setForever]=useState(true)
 const [generationCount,setGenerationCount]=useState('')
 const [reason,setReason]=useState(''),[editing,setEditing]=useState<Grant|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState('')
 const [slot,setSlot]=useState('home_listings'),[listing,setListing]=useState(''),[listingQuery,setListingQuery]=useState('')
 const [listings,setListings]=useState<{id:string;title:string}[]>([]),[adTitle,setAdTitle]=useState(''),[target,setTarget]=useState(''),[image,setImage]=useState<File|null>(null)
 const [filter,setFilter]=useState('')
 const draftId=useRef<string|null>(null)
 const lookupVersion=useRef(0)
 const needsShop=kind!=='ai'
 function choose(u:Account,desired?:string|null){
   setAccount(u);setQuery(u.email);setResults([]);setShop(desired!==undefined?(desired??''):(u.shops.length===1?u.shops[0].id:''))
 }
 useEffect(()=>{
   const clock=setTimeout(()=>setStart(localInput(new Date())),0)
   const controller=new AbortController()
   if(!initialOwner)return ()=>{clearTimeout(clock);controller.abort()}
   fetch('/api/admin/privileges/search?q='+encodeURIComponent(initialOwner),{signal:controller.signal})
    .then(r=>r.ok?r.json():null).then(d=>{const u:Account|undefined=d?.users?.find((x:Account)=>x.id===initialOwner);if(u){setAccount(u);setQuery(u.email);setShop(u.shops.length===1?u.shops[0].id:'')}}).catch(()=>{})
   return ()=>{clearTimeout(clock);controller.abort()}
 },[initialOwner])
 useEffect(()=>{
   if(account||query.trim().length<3)return
   const controller=new AbortController()
   const timer=setTimeout(()=>{
     fetch('/api/admin/privileges/search?q='+encodeURIComponent(query.trim()),{signal:controller.signal})
       .then(async r=>{if(!r.ok)throw Error('Търсенето е недостъпно.');return r.json()})
       .then(d=>{
         const users:Account[]=d.users??[];setResults(users)
         const exact=users.filter(u=>u.email.toLowerCase()===query.trim().toLowerCase())
         if(exact.length===1){const u=exact[0];setAccount(u);setQuery(u.email);setShop(u.shops.length===1?u.shops[0].id:'');setResults([])}
       }).catch(e=>{if(e.name!=='AbortError')setMessage(e.message)})
   },300)
   return ()=>{clearTimeout(timer);controller.abort()}
 },[query,account])
 useEffect(()=>{
   if(kind!=='ad'||!shop||!['home_listings','catalog_listings'].includes(slot)||editing)return
   const controller=new AbortController()
   const timer=setTimeout(()=>{
     setListings([])
     fetch('/api/admin/privileges/listings?shop='+encodeURIComponent(shop)+'&q='+encodeURIComponent(listingQuery),{signal:controller.signal})
      .then(r=>r.ok?r.json():null).then(d=>{if(d)setListings(d.listings??[])}).catch(()=>{})
   },250)
   return ()=>{clearTimeout(timer);controller.abort()}
 },[kind,shop,slot,listingQuery,editing])
 function reset(){
   lookupVersion.current++;setEditing(null);setAccount(null);setQuery('');setResults([]);setShop('');setKind('plan');setValue('build')
   setStart(localInput(new Date()));setEnd('');setForever(true);setReason('');setTiers(['standard','premium','ultra'])
   setGenerationCount('')
   setListing('');setListingQuery('');setAdTitle('');setTarget('');setImage(null);draftId.current=null
 }
 async function edit(g:Grant){
   const version=++lookupVersion.current
   setBusy(true);setMessage('')
   try{
     const r=await fetch('/api/admin/privileges/search?q='+encodeURIComponent(g.owner_id))
     const d=await r.json();const u:Account|undefined=d.users?.find((x:Account)=>x.id===g.owner_id)
     if(!r.ok||!u)throw Error('Получателят е недостъпен.')
     if(version!==lookupVersion.current)return
     choose(u,g.shop_id);setEditing(g);setKind(g.kind);setReason(g.reason)
     setStart(localInput(new Date(g.starts_at)));setEnd(g.ends_at?localInput(new Date(g.ends_at)):'');setForever(!g.ends_at)
     setValue(String(g.config.plan??g.config.limit??(typeof g.config.bps==='number'?g.config.bps/100:undefined)??g.config.campaign??''))
     if(g.kind==='ai'){setTiers(g.config.tiers as string[]);setGenerationCount(typeof g.config.count==='number'?String(g.config.count):'')}
     document.getElementById('privilege-form')?.scrollIntoView()
   }catch(e){setMessage((e as Error).message)}finally{setBusy(false)}
 }
 async function submit(revoke?:Grant){
   if(busy)return
   if(!revoke&&(!account||(needsShop&&!shop))){setMessage('Избери получател и необходимия магазин.');return}
   if(!confirm(revoke?'Да се отнеме ли привилегията?':'Да се запише ли привилегията?'))return
   const revokeReason=revoke?prompt('Основание за отнемане:',''):null
   if(revoke&&(!revokeReason||revokeReason.trim().length<3||revokeReason.length>500))return
   setBusy(true);setMessage('')
   try{
     let campaign=String(editing?.config.campaign??'')
     if(!revoke&&kind==='ad'&&!editing){
       draftId.current??=crypto.randomUUID()
       const fd=new FormData()
       for(const [k,v] of Object.entries({id:draftId.current,shop,slot,listing,title:adTitle,target}))fd.set(k,v)
       if(image)fd.set('image',image)
       const draft=await fetch('/api/admin/privilege-ad-draft',{method:'POST',body:fd})
       const d=await draft.json()
       if(!draft.ok)throw Error(d.error??'Черновата не е създадена.')
       campaign=d.id
     }
     const config=kind==='plan'?{plan:value}:kind==='listing_limit'?{limit:Number(value)}:kind==='commission'?{bps:Math.round(Number(value)*100)}:
       kind==='ad'?{campaign}:editing?.kind==='ai'&&!['global_only','count_limited'].includes(String(editing.config.limit_mode))?{...editing.config,tiers,count:generationCount?Number(generationCount):null}:
       generationCount?{limit_mode:'count_limited',count:Number(generationCount),tiers}:{limit_mode:'global_only',tiers}
     const body=revoke?{owner:revoke.owner_id,shop:revoke.shop_id,kind:revoke.kind,config:revoke.config,start:revoke.starts_at,end:revoke.ends_at,reason:revokeReason,id:revoke.id,revoke:true}:
       {owner:account?.id,shop:kind==='ai'&&!editing?null:shop||null,kind,config,start:new Date(start).toISOString(),end:forever&&kind!=='ad'?null:new Date(end).toISOString(),reason,id:editing?.id}
     const r=await fetch('/api/admin/privileges',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
     if(!r.ok){const d=await r.json();throw Error(d.error??'Записът не успя.')}
     reset();setMessage('Промяната е записана.');router.refresh()
   }catch(e){setMessage((e as Error).message)}finally{setBusy(false)}
 }
 return <>
 <form id="privilege-form" className="space-y-3 rounded-lg border border-line bg-white p-4" onSubmit={e=>{e.preventDefault();void submit()}}>
 <h2 className="font-semibold">{editing?'Редактиране':'Нова привилегия'}</h2>
 <label>Имейл на получателя<input className={field} type="text" autoComplete="off" placeholder="Въведи имейл" value={query} onChange={e=>{
   lookupVersion.current++;setQuery(e.target.value);setAccount(null);setResults([]);setShop('');setEditing(null);setListing('');draftId.current=null
 }}/></label>
 {!account&&results.map(u=><button type="button" className={button} key={u.id} onClick={()=>choose(u)}>{u.name||u.email} · {u.email}</button>)}
 {account&&<p className="rounded border border-line p-2 text-sm">{account.name||account.email} · {account.email}<br/>Магазини: {account.shops.map(s=>s.name).join(', ')||'Няма'}</p>}
 <label>Тип<select className={field} value={kind} disabled={!!editing} onChange={e=>{
   setKind(e.target.value);setValue(e.target.value==='plan'?'build':'');setForever(e.target.value!=='ad');setGenerationCount('')
   setShop(e.target.value==='ai'?'':account?.shops.length===1?account.shops[0].id:'');draftId.current=null
 }}>{Object.entries(labels).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
 {needsShop&&account&&<label>Магазин<select className={field} required value={shop} disabled={!!editing} onChange={e=>{setShop(e.target.value);setListing('');setListings([]);draftId.current=null}}>
 <option value="">Избери магазин</option>{account.shops.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>}
 {needsShop&&account&&!account.shops.length&&<p role="alert">Получателят няма магазин.</p>}
 {account?.shops.find(s=>s.id===shop)?.paid&&<p className="text-sm text-amber-800">Периодичното Stripe таксуване продължава.</p>}
 {kind==='plan'&&<label>План<select className={field} value={value} onChange={e=>setValue(e.target.value)}>{[['free','Free'],['build','Build'],['pro','Build Pro'],['business','Business']].map(([p,l])=><option key={p} value={p}>{l}</option>)}</select></label>}
 {(kind==='commission'||kind==='listing_limit')&&<label>{kind==='commission'?'Комисиона (%)':'Лимит на обявите'}<input required type="number" min="0" max={kind==='commission'?100:999999} step={kind==='commission'?'0.01':'1'} className={field} value={value} onChange={e=>setValue(e.target.value)}/></label>}
 <div className="grid gap-3 md:grid-cols-2">
 <label>Начало<input required type="datetime-local" className={field} value={start} onChange={e=>setStart(e.target.value)}/></label>
 {(kind==='ad'||!forever)&&<label>Край<input required type="datetime-local" className={field} value={end} onChange={e=>setEnd(e.target.value)}/></label>}
 </div>
 {kind!=='ad'&&<label><input type="checkbox" checked={forever} onChange={e=>setForever(e.target.checked)}/> Безсрочно</label>}
 {kind==='ai'&&<fieldset><legend>Тарифи</legend>{Object.entries(tierNames).map(([t,label])=><label key={t} className="mr-3"><input type="checkbox" checked={tiers.includes(t)} onChange={e=>setTiers(e.target.checked?[...tiers,t]:tiers.filter(x=>x!==t))}/> {label}</label>)}
 <label className="mt-3 block">Общ брой генерации<input type="number" min="1" max="999999" step="1" className={field} placeholder="Без индивидуален лимит" value={generationCount} onChange={e=>setGenerationCount(e.target.value)}/></label>
 <p className="text-sm text-muted">Остави празно за неограничен брой в рамките на глобалните защити.</p>
 {editing&&!['global_only','count_limited'].includes(String(editing.config.limit_mode))&&<p className="text-sm">Другите съществуващи индивидуални лимити се запазват.</p>}</fieldset>}
 {kind==='ad'&&!editing&&<div className="space-y-3">
 <label>Позиция<select className={field} value={slot} onChange={e=>{setSlot(e.target.value);setListing('');draftId.current=null}}>{['home_listings','home_shops','home_left','home_right','catalog_listings','catalog_banner','stores_shops'].map(x=><option key={x}>{x}</option>)}</select></label>
 <label>Заглавие<input required minLength={3} maxLength={80} className={field} value={adTitle} onChange={e=>setAdTitle(e.target.value)}/></label>
 {['home_listings','catalog_listings'].includes(slot)&&<><label>Търси обява<input className={field} value={listingQuery} onChange={e=>{setListingQuery(e.target.value);setListing('');setListings([])}}/></label>
 <label>Обява<select required className={field} value={listing} onChange={e=>setListing(e.target.value)}><option value="">Избери обява</option>{listings.map(l=><option key={l.id} value={l.id}>{l.title}</option>)}</select></label></>}
 {['home_left','home_right','catalog_banner'].includes(slot)&&<><label>HTTPS адрес<input required type="url" className={field} value={target} onChange={e=>setTarget(e.target.value)}/></label>
 <label>Банер до 1 MB<input required type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>setImage(e.target.files?.[0]??null)}/></label></>}
 </div>}
 <label>Основание<input required minLength={3} maxLength={500} className={field} value={reason} onChange={e=>setReason(e.target.value)}/></label>
 <button disabled={busy||(kind==='ai'&&!tiers.length)} className={button}>Запази</button> <button type="button" className={button} onClick={reset}>Отказ</button>
 </form>
 {message&&<p role="status">{message}</p>}
 <input className={field} placeholder="Филтрирай по получател или тип" value={filter} onChange={e=>setFilter(e.target.value)}/>
 <div className="overflow-x-auto rounded-lg border border-line"><table className="w-full text-left text-xs"><thead className="bg-subtle"><tr>{['Получател','Тип / подробности','Период','Статус','Действия'].map(x=><th key={x} className="whitespace-nowrap border-b border-line px-2 py-1.5 font-semibold">{x}</th>)}</tr></thead>
 <tbody>{privileges.filter(g=>(names[g.owner_id]??g.owner_id).toLowerCase().includes(filter.toLowerCase())||labels[g.kind]?.toLowerCase().includes(filter.toLowerCase())).map(g=>{
 const status=g.revoked_at?'Отнета':Date.parse(g.starts_at)>timestamp?'Предстояща':g.ends_at&&Date.parse(g.ends_at)<=timestamp?'Изтекла':g.kind==='ai'&&typeof g.config.count==='number'&&usage[g.id]!=null&&usage[g.id]>=g.config.count?'Изчерпана':'Активна'
 const used=usage[g.id],limit=typeof g.config.count==='number'?g.config.count:null
 const tiers=Array.isArray(g.config.tiers)?g.config.tiers.map(t=>tierNames[String(t)]??String(t)).join(', '):''
 const detail=g.kind==='plan'?String(g.config.plan??''):g.kind==='listing_limit'?String(g.config.limit??'')+' обяви':
   g.kind==='commission'&&typeof g.config.bps==='number'?String(g.config.bps/100)+'%':g.kind==='ad'?'Рекламна кампания':''
 return <tr key={g.id} className="border-b border-line align-top last:border-0"><td className="px-2 py-1.5 font-medium">{names[g.owner_id]??'Получател'}
 {g.shop_id&&<span className="block font-normal text-muted">{shopNames[g.shop_id]??'Магазин'}</span>}</td>
 <td className="px-2 py-1.5">{labels[g.kind]}
 {g.kind==='ai'?<>
 <strong className="block" title="Броят включва текущите резервации">{used==null?'—':used} / {limit??'∞'} използвани</strong>
 <span className="block text-muted">{limit==null?'Без общ лимит':used==null?'Остатъкът е недостъпен':'Остават '+Math.max(0,limit-used)}</span>
 <span className="block text-muted">{tiers}</span>
 {g.config.limit_mode==null&&<span className="block text-muted">
 {typeof g.config.daily==='number'?'Дневно '+g.config.daily+' · ':''}
 {typeof g.config.monthly==='number'?'Месечно '+g.config.monthly:''}
 {typeof g.config.budget_cents==='number'?' · Бюджет '+(g.config.budget_cents/100).toFixed(2)+' €':''}</span>}
 </>:detail&&<span className="block text-muted">{detail}</span>}
 <span className="block max-w-64 truncate text-muted" title={g.reason}>{g.reason}</span></td>
 <td className="whitespace-nowrap px-2 py-1.5" title={new Date(g.starts_at).toLocaleString('bg-BG')+' – '+(g.ends_at?new Date(g.ends_at).toLocaleString('bg-BG'):'Безсрочно')}>
 {new Date(g.starts_at).toLocaleDateString('bg-BG')}<span className="block text-muted">{g.ends_at?'до '+new Date(g.ends_at).toLocaleDateString('bg-BG'):'Безсрочно'}</span></td>
 <td className="whitespace-nowrap px-2 py-1.5">{status}</td>
 <td className="whitespace-nowrap px-2 py-1.5">{!g.revoked_at&&<div className="flex gap-1">
 <button className="rounded border border-line px-2 py-1 hover:bg-subtle" onClick={()=>void edit(g)}>Редакция</button>
 <button className="rounded border border-line px-2 py-1 hover:bg-subtle" onClick={()=>void submit(g)}>Отнеми</button></div>}</td></tr>
 })}</tbody></table></div>
 <details><summary className="cursor-pointer font-semibold">История на промените</summary>{history.map(h=><p key={h.id} className="border-b py-2 text-sm">{new Date(h.created_at).toLocaleString('bg-BG')} · {h.action} · {h.actor} · {h.privilege_id} · {h.reason}</p>)}</details>
 </>
}
