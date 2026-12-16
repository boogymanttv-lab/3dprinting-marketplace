import { createAdminClient } from '@/lib/supabase/admin'
import { ruleEnabled } from '@/lib/foundation/rules'
import { ActionForm } from './ActionForm'

/** R4: information BEFORE ordering for personalised items. Off until the rule is on. */
export async function PersonalisedNotice({ listingId }: { listingId: string }) {
  if (!(await ruleEnabled('personalised_items'))) return null
  const { data } = await createAdminClient().from('listing_legal_flags').select('personalised, personalised_note').eq('listing_id', listingId).maybeSingle()
  if (!data?.personalised) return null
  return <p className="rounded-lg border border-line bg-subtle p-3 text-[13px] leading-relaxed text-muted">Изделието е изработено по поръчка. Правото на отказ може да не се прилага за персонализирани изделия.{data.personalised_note ? ` ${data.personalised_note}` : ''}</p>
}

/** R6: public safety report form on the listing page. Off until the rule is on. */
export async function SafetyReport({ listingId }: { listingId: string }) {
  if (!(await ruleEnabled('safety_reports'))) return null
  return (
    <details className="mt-4 rounded-lg border border-line bg-white p-3 text-sm">
      <summary className="cursor-pointer text-muted">Подай сигнал за тази обява</summary>
      <div className="mt-3">
        <ActionForm endpoint="/api/safety-reports" fixed={{ listing_id: listingId }} submit="Изпрати сигнала" success="Благодарим. Получихме сигнала ти." compact fields={[
          { name: 'category', label: 'Причина', type: 'select', required: true, options: [['unsafe_product', 'Опасен продукт'], ['counterfeit', 'Фалшификат'], ['illegal', 'Незаконно съдържание'], ['other', 'Друго']] },
          { name: 'description', label: 'Опиши проблема', type: 'textarea', required: true, max: 2000 },
          { name: 'email', label: 'Имейл за отговор (ако не си влязъл в профила)', type: 'email', max: 254 },
        ]} />
      </div>
    </details>
  )
}
