'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useState } from 'react'
import { ChevronRight, Menu, PanelLeftClose, PanelLeftOpen, Search, ArrowUpRight, Bell } from 'lucide-react'
import { navFor, type DashboardContext } from '@/components/dashboard/navigation'

export default function AdminControlFrame({role,children}:{role:DashboardContext['role'];children:React.ReactNode}){
  const path=usePathname()
  const [compact,setCompact]=useState(false),[mobile,setMobile]=useState(false),[search,setSearch]=useState('')
  const groups=navFor('admin',{role,name:'',email:'',shop:null,unread:0,ads:true,manufacturing:true})
  const links=groups.flatMap(g=>g.items)
  const current=links.filter(l=>path===l.href||path.startsWith(l.href+'/')).at(-1)
  const filtered=groups.map(g=>({...g,items:g.items.filter(l=>l.label.toLocaleLowerCase('bg').includes(search.toLocaleLowerCase('bg')))})).filter(g=>g.items.length)
  return <div className="min-h-screen bg-[#f7f7fa] text-ink">
    <header className="sticky top-0 z-30 flex min-h-16 items-center gap-2 border-b border-line bg-white px-3 sm:gap-3 sm:px-4 lg:px-6">
      <button className="rounded border border-line p-2 lg:hidden" onClick={()=>setMobile(!mobile)} aria-label="Административно меню" aria-expanded={mobile} aria-controls="admin-sidebar"><Menu size={20}/></button>
      <Link href="/admin" className="font-semibold tracking-tight">3DPrintingBG <span className="hidden text-muted sm:inline">/ Администрация</span></Link>
      <span className="ml-auto text-sm text-muted">{role}</span>
      {(role==='operator'||role==='super_admin')&&<Link href="/admin/incidents" className="rounded border border-line p-2" aria-label="Административни сигнали"><Bell size={18}/></Link>}
      <Link href="/" aria-label="Към платформата" className="flex items-center gap-1 rounded border border-line px-3 py-2 text-sm"><span className="hidden sm:inline">Към платформата</span><ArrowUpRight size={15}/></Link>
    </header>
    <div className={'lg:grid '+(compact?'lg:grid-cols-[68px_minmax(0,1fr)]':'lg:grid-cols-[260px_minmax(0,1fr)]')}>
      <aside id="admin-sidebar" className={(mobile?'block':'hidden')+' border-r border-line bg-white lg:block'}>
        <div className="space-y-4 p-3 lg:sticky lg:top-16 lg:max-h-[calc(100vh-64px)] lg:overflow-y-auto">
          <button type="button" className="hidden rounded border border-line p-2 lg:block" onClick={()=>setCompact(!compact)} aria-label={compact?'Разшири менюто':'Свий менюто'}>{compact?<PanelLeftOpen size={18}/>:<PanelLeftClose size={18}/>}</button>
          {!compact&&<label className="flex items-center gap-2 rounded border border-line px-2 py-2"><Search size={16}/><input className="min-w-0 flex-1 text-sm outline-none" placeholder="Търси раздел" value={search} onChange={e=>setSearch(e.target.value)}/></label>}
          <nav aria-label="Администрация" className="space-y-4">{(compact?groups:filtered).map((g,i)=><div key={g.label??i}>
            {!compact&&g.label&&<p className="mb-1 px-2 text-xs font-semibold uppercase text-muted">{g.label}</p>}
            {g.items.map(l=><Link key={l.href} href={l.href} title={l.label} aria-label={l.label} onClick={()=>setMobile(false)}
              aria-current={current?.href===l.href?'page':undefined} className={'flex min-h-10 items-center gap-3 rounded px-2 text-sm '+(current?.href===l.href?'bg-gold-soft text-gold':'text-muted hover:bg-subtle')}>
              <l.icon size={18} className="shrink-0"/>{!compact&&l.label}</Link>)}
          </div>)}</nav>
        </div>
      </aside>
      <main id="main" className="min-w-0 p-4 sm:p-6 lg:p-8">
        <nav className="mb-5 flex items-center gap-2 text-sm text-muted" aria-label="Навигация"><Link href="/admin">Контролен център</Link>{current&&current.href!=='/admin'&&<><ChevronRight size={14}/><span>{current.label}</span></>}</nav>
        {children}
      </main>
    </div>
  </div>
}
