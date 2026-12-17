import { createHmac, timingSafeEqual } from 'node:crypto'

export const PRIVACY_KINDS = ['access', 'portability', 'rectification', 'erasure', 'restriction', 'objection', 'withdrawal'] as const
export type PrivacyKind = (typeof PRIVACY_KINDS)[number]
export const PRIVACY_LABELS: Record<PrivacyKind, string> = { access: 'Достъп до данните', portability: 'Преносимост', rectification: 'Поправка', erasure: 'Изтриване',
  restriction: 'Ограничаване на обработването', objection: 'Възражение', withdrawal: 'Оттегляне на съгласие' }
export const CONNECT_BLOCKER_LABELS: Record<string, string> = { no_connect_account: 'Няма свързан акаунт', open_orders: 'Има неприключени поръчки', ledger_reconcile_pending: 'Чака съгласуване на комисионния регистър',
  stripe_open_dispute: 'Има отворен спор в Stripe', stripe_check_failed: 'Проверката в Stripe не успя (по подразбиране блокира)' }
export const BLOCKER_LABELS: Record<string, string> = { open_orders_as_buyer: 'Има неприключени поръчки като купувач', open_orders_as_seller: 'Има неприключени поръчки като производител',
  active_subscription: 'Има активен абонамент', connect_account_open: 'Свързан Stripe акаунт (първо се прекратява връзката от панела по-долу)', uninvoiced_commission: 'Има нефактурирана комисионна',
  draft_invoice: 'Има чернова на фактура', ledger_reconcile_pending: 'Чака съгласуване на комисионния регистър', open_safety_or_complaint: 'Има отворен сигнал или жалба' }

/** One-click unsubscribe token: HMAC of the user id. No secret configured means no token and no link (never a guessable one). */
const secret = () => { const s = process.env.PRINTINGBG_UNSUBSCRIBE_SECRET; return s && s.length >= 32 ? s : null }
export function unsubscribeToken(userId: string): string | null {
  const k = secret(); if (!k) return null
  return `${userId}.${createHmac('sha256', k).update('unsubscribe:' + userId).digest('hex')}`
}
export function verifyUnsubscribeToken(token: unknown): string | null {
  const k = secret(); if (!k || typeof token !== 'string' || token.length > 120) return null
  const [id, sig] = token.split('.')
  if (!id || !sig || !/^[0-9a-f-]{36}$/i.test(id) || !/^[0-9a-f]{64}$/.test(sig)) return null
  const want = createHmac('sha256', k).update('unsubscribe:' + id).digest()
  const got = Buffer.from(sig, 'hex')
  return got.length === want.length && timingSafeEqual(got, want) ? id : null
}
/** Marketing mail may be sent only to an explicit current "granted" (see marketing_opted_in) and must carry this link; transactional mail is not affected. */
export function unsubscribeUrl(origin: string, userId: string): string | null {
  const t = unsubscribeToken(userId); return t ? `${origin}/unsubscribe?t=${t}` : null
}
