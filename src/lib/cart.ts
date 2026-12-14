// Количка — чисто клиентска функционалност (localStorage), без база данни.
// Позволява продукти от различни магазини едновременно. При checkout
// (/cart) всеки артикул се превръща в отделна поръчка чрез /api/orders,
// със споделена информация за доставка/телефон.

export interface CartItem {
  listingId: string
  title: string
  price: number
  currency: string
  image: string | null
  shopId: string
  shopName: string
  maxQty: number
  qty: number
}

const STORAGE_KEY = 'cart-items'
export const CART_EVENT = 'cart-updated'

export function cartStorageSnapshot() {
  try { return localStorage.getItem(STORAGE_KEY) ?? '[]' } catch { return '[]' }
}

export function subscribeToCart(change: () => void) {
  window.addEventListener(CART_EVENT, change)
  window.addEventListener('storage', change)
  return () => {
    window.removeEventListener(CART_EVENT, change)
    window.removeEventListener('storage', change)
  }
}

export function parseCart(raw: string | null): CartItem[] {
  try {
    const value = JSON.parse(raw ?? '[]')
    return Array.isArray(value) ? value : []
  } catch { return [] }
}

function read(): CartItem[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function write(items: CartItem[]): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items))
    window.dispatchEvent(new Event(CART_EVENT))
    return true
  } catch {
    return false
  }
}

export function getCart(): CartItem[] {
  return read()
}

export function getCartCount(): number {
  return read().reduce((sum, i) => sum + i.qty, 0)
}

export function addToCart(item: Omit<CartItem, 'qty'>, qty = 1): number {
  const items = read()
  const existing = items.find(i => i.listingId === item.listingId)
  const previous = existing?.qty ?? 0
  const next = Math.min(previous + qty, item.maxQty)
  if (existing) {
    existing.qty = next
  } else {
    items.push({ ...item, qty: next })
  }
  return write(items) ? Math.max(0, next - previous) : 0
}

export function updateCartQty(listingId: string, qty: number): void {
  const items = read()
  if (qty <= 0) {
    write(items.filter(i => i.listingId !== listingId))
    return
  }
  const existing = items.find(i => i.listingId === listingId)
  if (existing) existing.qty = Math.min(qty, existing.maxQty)
  write(items)
}

export function removeFromCart(listingId: string): void {
  write(read().filter(i => i.listingId !== listingId))
}

export function clearCart(): void {
  write([])
}
