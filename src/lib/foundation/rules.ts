import { cache } from 'react'
import { createAdminClient } from '@/lib/supabase/admin'

export const RULE_KEYS = ['require_seller_declaration', 'card_requires_confirmed_seller', 'show_seller_badge', 'withdrawal_button',
  'gpsr_listing_fields', 'dac7_reporting', 'seller_type_form', 'seller_status_before_order', 'ranking_transparency',
  'personalised_items', 'safety_reports', 'terms_notice', 'seller_complaints', 'legal_mail', 'privacy_requests', 'data_retention', 'order_complaints', 'seller_confirmation'] as const
export type RuleKey = (typeof RULE_KEYS)[number]

/** Unconfirmed legal rules. Every rule is OFF unless its row says otherwise; a read failure also means OFF. */
export const getLegalRules = cache(async (): Promise<Record<RuleKey, boolean>> => {
  const rules = Object.fromEntries(RULE_KEYS.map(k => [k, false])) as Record<RuleKey, boolean>
  const { data, error } = await createAdminClient().from('legal_rules').select('key, enabled')
  if (error || !data) return rules
  for (const r of data) if ((RULE_KEYS as readonly string[]).includes(r.key)) rules[r.key as RuleKey] = r.enabled === true
  return rules
})
export async function ruleEnabled(key: RuleKey): Promise<boolean> { return (await getLegalRules())[key] }

/** The configurable value of a rule (e.g. window_days). Unconfirmed legal periods live here, never in code. */
export async function ruleConfig(key: RuleKey): Promise<Record<string, unknown>> {
  const { data } = await createAdminClient().from('legal_rules').select('config').eq('key', key).maybeSingle()
  return (data?.config ?? {}) as Record<string, unknown>
}
