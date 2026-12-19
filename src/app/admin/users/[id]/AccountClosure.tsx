'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'

type Preview = {
  shops:number; listings:number; open_orders:number; closed_orders:number
  subscriptions:number; active_subscriptions:number; ads:number; ai:number; pending_finance:number
  closure:null|{finished_at:string|null;auth_deleted_at:string|null}
}

const stages:Record<string,string> = {
  auth:'закриване в Supabase Auth',
  billing:'спиране на подновяванията и сверяване на Stripe',
  storage:'почистване на несвързани файлове',
}

export default function AccountClosure({id,identity,preview}:{id:string;identity:string;preview:Preview}) {
  const router=useRouter()
  const [open,setOpen]=useState(false)
  const [confirmation,setConfirmation]=useState('')
  const [reason,setReason]=useState('')
  const [acknowledged,setAcknowledged]=useState(false)
  const [busy,setBusy]=useState(false)
  const [result,setResult]=useState('')
  const counts=[
    ['Магазини',preview.shops],['Обяви',preview.listings],
    ['Активни поръчки',preview.open_orders],['Приключени поръчки',preview.closed_orders],
    ['Активни или неприключени абонаменти',preview.active_subscriptions],['Свързани Stripe абонаменти за проверка',preview.subscriptions],['Рекламни кампании',preview.ads],
    ['AI операции',preview.ai],['Финансови записи за сверяване',preview.pending_finance],
  ] as const

  async function submit(event:React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || confirmation!=='DELETE' || reason.trim().length<10 || !acknowledged) return
    setBusy(true)
    try {
      const response=await fetch('/api/admin/users/'+id+'/delete',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({confirmation,reason,acknowledged}),
      })
      const data=await response.json()
      if (!response.ok) throw new Error(data.error??'Операцията не успя.')
      setResult(data.complete?'Акаунтът е окончателно закрит.':
        'Достъпът е блокиран. Остава: '+(data.pending as string[]).map(step=>stages[step]??step).join(', ')+'.')
      setOpen(false)
      setAcknowledged(false)
      setConfirmation('')
      router.refresh()
    } catch (error) {
      setResult(error instanceof Error?error.message:'Операцията не успя.')
    } finally { setBusy(false) }
  }

  return <section className="space-y-3 rounded-lg border border-danger/30 bg-white p-4">
    <h2 className="font-semibold">Необратими действия</h2>
    <p className="break-all text-sm">{identity} · {id}</p>
    {preview.closure?.finished_at?<p>Акаунтът е окончателно закрит.</p>:<>
      <dl className="grid gap-2 text-sm sm:grid-cols-2">
        {counts.map(([label,value])=><div key={label} className="flex justify-between gap-2 rounded bg-subtle px-3 py-2">
          <dt>{label}</dt><dd className="font-semibold">{value}</dd>
        </div>)}
      </dl>
      <p className="text-sm">Достъпът и сесиите се прекратяват веднага. Профилът и магазините се анонимизират, обявите се скриват, а привилегиите и активните реклами се спират. Адресният указател, запазените търсения и допустимите несвързани файлове се премахват.</p>
      <p className="text-sm">Поръчките, плащанията, фактурите, Stripe референциите, доказателствата по спорове и неизпълнените услуги остават за обработка. Подновяванията на потвърдените абонаменти се спират. Възстановяванията и Stripe Connect салдата се обработват отделно.</p>
      {!open?<button type="button" className="rounded border border-danger px-3 py-2 text-sm text-danger" onClick={()=>setOpen(true)}>
        {preview.closure?'Продължи закриването':'Окончателно изтриване на акаунта'}
      </button>:<form className="space-y-3" onSubmit={submit}>
        <label className="block text-sm">Основание<textarea className="mt-1 block w-full rounded border p-2" required minLength={10} maxLength={500}
          value={reason} onChange={event=>setReason(event.target.value)}/></label>
        <label className="block text-sm">Въведи DELETE<input className="mt-1 block w-full rounded border p-2" required autoComplete="off"
          value={confirmation} onChange={event=>setConfirmation(event.target.value)}/></label>
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" required checked={acknowledged}
          onChange={event=>setAcknowledged(event.target.checked)}/> Потвърждавам повторно окончателното закриване и запазването на необходимите исторически записи.</label>
        <div className="flex flex-wrap gap-2">
          <button type="submit" className="rounded bg-danger px-3 py-2 text-sm text-white disabled:opacity-50"
            disabled={busy || confirmation!=='DELETE' || !acknowledged || reason.trim().length<10}>{busy?'Обработва се…':'Потвърди закриването'}</button>
          <button type="button" className="rounded border px-3 py-2 text-sm" disabled={busy} onClick={()=>setOpen(false)}>Назад</button>
        </div>
      </form>}
    </>}
    {result&&<p role="status" className="text-sm">{result}</p>}
  </section>
}
