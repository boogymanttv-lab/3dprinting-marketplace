import { createClient } from '@/lib/supabase/server'
import { ruleEnabled } from '@/lib/foundation/rules'
import { ActionForm } from './ActionForm'

const STATUS: Record<string, string> = { requested: 'Заявката е изпратена до производителя', acknowledged: 'Производителят е потвърдил получаването', rejected: 'Заявката е записана, но не може да се обработи като отказ' }
/** R3: the buyer's "withdraw from order" block. Not rendered while the rule is off. Nothing here refunds or cancels the order. */
export async function WithdrawalSection({ orderId }: { orderId: string }) {
  if (!(await ruleEnabled('withdrawal_button'))) return null
  const supabase = await createClient()
  const { data: w } = await supabase.from('order_withdrawals').select('status, rejected_reason, requested_at').eq('order_id', orderId).maybeSingle()
  return (
    <section aria-label="Отказ от поръчка" className="mt-6 rounded-xl border border-line bg-white p-5">
      <h3 className="mb-1 text-base font-semibold text-ink">Отказ от поръчка</h3>
      {w ? <p className="text-sm text-muted">{STATUS[w.status]}{w.rejected_reason === 'personalised' ? ' (изделието е изработено по поръчка).' : w.rejected_reason === 'window_closed' ? ' (срокът е изтекъл).' : '.'} Потвърждение е изпратено на имейла ти.</p> : <>
        <p className="mb-3 text-sm text-muted">Можеш да заявиш отказ от тази поръчка. Ще получиш потвърждение по имейл. Това не е решение по правото на отказ.</p>
        <ActionForm endpoint={`/api/orders/${orderId}/withdrawal`} fields={[{ name: 'note', label: 'Бележка (по желание)', type: 'textarea', max: 1000 }]} submit="Заявявам отказ" success="Заявката е изпратена. Провери имейла си за потвърждение." compact />
      </>}
    </section>
  )
}
