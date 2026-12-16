export const SELLER_TYPES = ['hobbyist', 'trader_individual', 'trader_company'] as const
export type SellerType = (typeof SELLER_TYPES)[number]
export type SellerTypeState = SellerType | 'unset'
export const VERIFICATION_STATUSES = ['unconfirmed', 'pending', 'confirmed', 'restricted'] as const
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number]

export const sellerTypeLabels: Record<SellerTypeState, string> = {
  unset: 'Не е избран',
  hobbyist: 'Любител',
  trader_individual: 'Търговец – физическо лице',
  trader_company: 'Търговец – фирма',
}
export const verificationLabels: Record<VerificationStatus, string> = {
  unconfirmed: 'Непотвърден', pending: 'В процес на проверка', confirmed: 'Потвърден', restricted: 'Ограничен',
}

export interface DeclareInput { shopId: string; sellerType: SellerType; declaredTrader: boolean; declarationId: string }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function parseDeclareInput(body: unknown): DeclareInput | null {
  if (!body || typeof body !== 'object') return null
  const b = body as Record<string, unknown>
  if (typeof b.shopId !== 'string' || !UUID.test(b.shopId) || typeof b.declarationId !== 'string' || !UUID.test(b.declarationId)) return null
  if (!(SELLER_TYPES as readonly unknown[]).includes(b.sellerType) || typeof b.declaredTrader !== 'boolean') return null
  // a hobbyist cannot declare trader status and a trader type must
  if ((b.sellerType === 'hobbyist') === b.declaredTrader) return null
  return { shopId: b.shopId, sellerType: b.sellerType as SellerType, declaredTrader: b.declaredTrader, declarationId: b.declarationId }
}
