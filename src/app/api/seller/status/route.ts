import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { ruleEnabled } from '@/lib/foundation/rules'

/** What the owner's form needs: the profile, the private details and the ACTIVE declaration. `enabled` is false while the rule is off. */
export async function GET() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!(await ruleEnabled('seller_type_form'))) return NextResponse.json({ enabled: false })
  const { data: shop } = await supabase.from('my_shop').select('id').eq('owner_id', user.id).maybeSingle()
  if (!shop) return NextResponse.json({ enabled: false })
  const [{ data: profile }, { data: priv }, { data: decl }] = await Promise.all([
    supabase.from('seller_profiles').select('seller_type, verification_status, declared_trader, declared_at').eq('shop_id', shop.id).maybeSingle(),
    supabase.from('shop_private').select('legal_name, legal_address, tin, contact_email').eq('shop_id', shop.id).maybeSingle(),
    createAdminClient().from('legal_declarations').select('id, version, body').eq('kind', 'seller_type').eq('active', true).eq('locale', 'bg')
      .order('version', { ascending: false }).limit(1).maybeSingle(),
  ])
  return NextResponse.json({ enabled: !!decl, shopId: shop.id, profile, private: priv, declaration: decl })
}
