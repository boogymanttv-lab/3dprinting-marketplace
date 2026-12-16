'use client'
import { useEffect, useState } from 'react'
import { ActionForm } from './ActionForm'

/** R4 (seller side) for the client-side listing edit page: shows itself only while the rule is on (the API answers 404 otherwise). */
export function PersonalisedToggleClient({ listingId }: { listingId: string }) {
  const [state, setState] = useState<{ personalised: boolean; note: string } | null>(null)
  useEffect(() => {
    let live = true
    fetch(`/api/listings/${listingId}/legal-flags`).then(r => r.ok ? r.json() : null).then(d => { if (live && d) setState({ personalised: d.personalised === true, note: d.personalised_note ?? '' }) }).catch(() => undefined)
    return () => { live = false }
  }, [listingId])
  if (!state) return null
  return (
    <section className="mt-6 rounded-xl border border-line bg-white p-5">
      <h3 className="mb-3 text-base font-semibold text-ink">Изделие по поръчка</h3>
      <ActionForm endpoint={`/api/listings/${listingId}/legal-flags`} method="PUT" submit="Запази" success="Запазено." compact fields={[
        { name: 'personalised', label: 'Изделието се изработва по поръчка на клиента (персонализирано)', type: 'checkbox', initial: state.personalised },
        { name: 'personalised_note', label: 'Пояснение за купувача (по желание)', type: 'textarea', max: 500, initial: state.note }]} />
    </section>
  )
}
