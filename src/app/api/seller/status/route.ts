import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { ruleEnabled } from '@/lib/foundation/rules'

/** What the owner's form needs: the profile, the private details and the ACTIVE declaration. `enabled` is false while the rule is off. */
export async function GET() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const formOn = await ruleEnabled('seller_type_form')
  const { data: shop } = await supabase.from('my_shop').select('id, company_name, company_address, eik').eq('owner_id', user.id).maybeSingle()
  if (!shop) return NextResponse.json({ enabled: false })
  const [{ data: profile }, { data: priv }, { data: decl }, { data: onboarding }] = await Promise.all([
    supabase.from('seller_profiles').select('seller_type, verification_status, declared_trader, declared_at, declaration_id').eq('shop_id', shop.id).maybeSingle(),
    supabase.from('shop_private').select('legal_name, legal_address, tin, contact_email').eq('shop_id', shop.id).maybeSingle(),
    formOn ? createAdminClient().from('legal_declarations').select('id, version, body, effective_from').eq('kind', 'seller_type').eq('active', true).eq('locale', 'bg')
      .order('version', { ascending: false }).limit(1).maybeSingle()
      : Promise.resolve({ data: null }),
    // The column is added by 005p-02. Older schemas remain compatible while it is awaiting approval.
    createAdminClient().from('shops').select('seller_onboarding_pending').eq('id', shop.id).eq('owner_id', user.id).maybeSingle(),
  ])
  let verification: { status: string; deadline_at: string | null; overdue: boolean; note: string | null } | null = null
  if (await ruleEnabled('seller_confirmation')) {
    const { data: c } = await supabase.from('seller_verification_cases').select('id, status, deadline_at, overdue_at').eq('shop_id', shop.id).in('status', ['awaiting_seller', 'needs_review', 'ready_for_review']).maybeSingle()
    if (c) {
      const { data: ev } = await supabase.from('seller_verification_events').select('note').eq('case_id', c.id).eq('action', 'info_requested').order('created_at', { ascending: false }).limit(1).maybeSingle()
      verification = { status: c.status, deadline_at: c.deadline_at, overdue: c.overdue_at != null, note: ev?.note ?? null }
    }
  }
  const details = { legal_name: priv?.legal_name || shop.company_name || '', legal_address: priv?.legal_address || shop.company_address || '',
    tin: priv?.tin || shop.eik || '', contact_email: priv?.contact_email || user.email || '' }
  return NextResponse.json({ enabled: formOn && !!decl, shopId: shop.id, profile, private: details, declaration: decl, verification,
    onboardingPending: onboarding?.seller_onboarding_pending === true },
    { headers: { 'Cache-Control': 'private, no-store' } })
}
