import { ruleEnabled } from '@/lib/foundation/rules'
import { createAdminClient } from '@/lib/supabase/admin'
import { SellerBadge } from './SellerBadge'

/** R2: who sells, and whether consumer rights apply, BEFORE the buyer orders. Renders nothing unless the rule is on AND the seller declared a status. */
export async function SellerStatusNotice({ shopId }: { shopId: string }) {
  if (!(await ruleEnabled('seller_status_before_order'))) return null
  const { data } = await createAdminClient().from('seller_profiles').select('seller_type, declared_trader').eq('shop_id', shopId).maybeSingle()
  if (!data || data.seller_type === 'unset' || data.declared_trader === null) return null
  return (
    <div role="note" className="rounded-xl border border-line bg-subtle p-3 text-sm text-muted">
      <p className="flex flex-wrap items-center gap-2 text-ink">Продавач: <SellerBadge type={data.seller_type} /></p>
      {data.declared_trader
        ? <p className="mt-1">Продавачът декларира, че е търговец.</p>
        : <p className="mt-1">Продавачът декларира, че не е търговец. Правата на потребителите по правото на ЕС може да не се прилагат към тази поръчка.</p>}
    </div>
  )
}
