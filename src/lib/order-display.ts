export const orderUuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
export const cardSessionId = /^cs_(?:test|live)_[A-Za-z0-9]{10,150}$/

export function orderNumber(id: string) {
  return '#' + id.slice(0,8).toUpperCase()
}
export function paymentLabel(method: string, intent?: string | null) {
  if (method === 'card') return intent ? 'Плащането с карта е потвърдено' : 'Картово плащане за проверка'
  return method === 'cod' ? 'Наложен платеж' : 'Плащане на място'
}
export function confirmedOrder(binding: { state: string; intent: string | null; amount: number },
  order: { stripe_payment_intent_id: string | null; payment_method: string; total_amount: number } | null) {
  return binding.state === 'paid' && !!binding.intent && !!order && order.payment_method === 'card' &&
    order.stripe_payment_intent_id === binding.intent && Math.round(Number(order.total_amount) * 100) === binding.amount
}
