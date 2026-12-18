'use client'

import { useState } from 'react'
import { CommunicationComposer } from './CommunicationComposer'
import { ContractComposer } from './ContractComposer'
import { EmailComposer, type Campaign, type Recipient } from './EmailComposer'

type Props = { recipients: Recipient[]; sellerIds: string[]; buyerIds: string[]; history: Campaign[]; ready: boolean; queueEnabled: boolean }
export function EmailWorkspace(props: Props) {
  const [mode, setMode] = useState<'service'|'contract'|'marketing'>('service')
  return <div className="email-workspace space-y-5">
    <nav aria-label="Вид комуникация" className="email-workspace-nav flex flex-wrap gap-2">
      {([['service','Служебни и платформени'],['contract','Договорни'],['marketing','Маркетингови']] as const).map(([v,label]) =>
        <button key={v} type="button" aria-pressed={mode === v} onClick={() => setMode(v)}
          className={'rounded-lg border px-4 py-2 text-sm ' + (mode === v ? 'border-accent bg-accent text-white' : 'border-line')}>{label}</button>)}
    </nav>
    {mode === 'service' ? <CommunicationComposer /> : mode === 'contract' ? <ContractComposer /> :
      <section className="space-y-3"><h2 className="text-xl font-semibold">Маркетингови кампании</h2>
        <p className="text-sm text-muted">Само до получатели с валидно маркетингово съгласие.</p><EmailComposer {...props} /></section>}
  </div>
}
