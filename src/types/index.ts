export type Json = string | number | boolean | null | { [key: string]: Json } | Json[]

// ── Auth ──────────────────────────────────────────
export type UserRole = 'user' | 'moderator' | 'operator' | 'super_admin'

export interface Profile {
  id: string
  email: string
  full_name: string | null
  avatar_url: string | null
  phone: string | null
  city: string | null
  role: UserRole
  is_deactivated: boolean
  deactivated_at: string | null
  created_at: string
  updated_at: string
}

export const ROLE_LABELS: Record<UserRole, string> = {
  user: 'Потребител',
  moderator: 'Модератор',
  operator: 'Оператор',
  super_admin: 'Главен админ',
}

// ── Plans ─────────────────────────────────────────
export interface Plan {
  id: string
  name: string
  price_monthly: number
  price_yearly: number | null
  max_listings: number | null
  description: string
  features: string[]
  stripe_price_id: string | null
  stripe_price_id_monthly: string | null
  stripe_price_id_yearly: string | null
  sort_order: number
}

export type BillingInterval = 'monthly' | 'yearly'

// ── Shop ──────────────────────────────────────────
export interface Shop {
  id: string
  owner_id: string
  name: string
  slug: string
  description: string | null
  logo_url: string | null
  banner_url: string | null
  city: string | null
  phone: string | null
  website: string | null
  company_name: string | null
  eik: string | null
  vat_number: string | null
  company_address: string | null
  plan_id: string
  plan_expires_at: string | null
  billing_interval: BillingInterval | null
  stripe_customer_id?: string | null
  stripe_subscription_id?: string | null
  stripe_connect_account_id?: string | null
  stripe_connect_onboarded?: boolean
  stripe_connect_charges_enabled?: boolean
  verified_at?: string | null
  top_at?: string | null
  stripe_live_connect_charges_enabled?: boolean
  stripe_connect_payouts_enabled?: boolean
  total_sales: number
  rating: number
  review_count: number
  is_active: boolean
  created_at: string
  updated_at: string
  // Joins
  plan?: Plan
  owner?: Profile
}

// ── Category ──────────────────────────────────────
export interface Category {
  id: string
  name: string
  slug: string
  icon: string | null
  parent_id: string | null
  sort_order: number
  // Joins
  subcategories?: Category[]
  parent?: Category
}

// ── Listing ───────────────────────────────────────
export type ListingCondition = 'new' | 'used' | 'refurbished'

export type MaterialType = 'pla' | 'petg' | 'abs' | 'tpu' | 'asa' | 'nylon' | 'resin' | 'wood_fill' | 'carbon_fiber' | 'metal_powder'

export const MATERIAL_LABELS: Record<MaterialType, string> = {
  pla: 'PLA',
  petg: 'PETG',
  abs: 'ABS',
  tpu: 'TPU',
  asa: 'ASA',
  nylon: 'Nylon',
  resin: 'Резин (Resin)',
  wood_fill: 'Wood Fill',
  carbon_fiber: 'Carbon Fiber',
  metal_powder: 'Метален прах',
}

export interface Listing {
  id: string
  shop_id: string
  category_id: string | null
  title: string
  description: string | null
  price: number
  currency: string
  quantity: number
  condition: ListingCondition
  material: MaterialType | null
  images: string[]
  tags: string[]
  city: string | null
  is_active: boolean
  is_featured: boolean
  is_request_order?: boolean
  promo_rank?: number
  promo_until?: string | null
  view_count: number
  moderation_status: 'active' | 'flagged'
  archived_at?: string | null
  moderation_note: string | null
  flagged_by: string | null
  flagged_at: string | null
  created_at: string
  updated_at: string
  // Joins
  shop?: Shop
  category?: Category
}

// ── Requests ("Заяви поръчка") ─────────────────────
export type RequestStatus = 'open' | 'assigned' | 'expired' | 'cancelled'
export type OfferStatus = 'pending' | 'accepted' | 'declined'

export interface PrintRequest {
  id: string
  buyer_id: string
  category_id: string | null
  title: string
  description: string
  image_url: string | null
  budget_min: number | null
  budget_max: number | null
  currency: string
  quantity: number | null
  city: string | null
  deadline: string | null
  status: RequestStatus
  offer_count: number
  accepted_offer_id: string | null
  created_at: string
  updated_at: string
  // Joins
  buyer?: Profile
  category?: Category
  offers?: RequestOffer[]
}

export interface RequestOffer {
  id: string
  request_id: string
  shop_id: string
  price: number
  currency: string
  eta_days: number | null
  message: string | null
  status: OfferStatus
  listing_id: string | null
  created_at: string
  // Joins
  shop?: Shop
  request?: PrintRequest
}

export const REQUEST_STATUS_LABELS: Record<RequestStatus, string> = {
  open: 'Отворена',
  assigned: 'Възложена',
  expired: 'Изтекла',
  cancelled: 'Отказана',
}

export const REQUEST_STATUS_COLORS: Record<RequestStatus, { bg: string; text: string }> = {
  open:      { bg: 'rgba(122,90,30,0.10)', text: '#7A5A1E' },
  assigned:  { bg: 'rgba(31,122,77,0.10)',  text: '#1F7A4D' },
  expired:   { bg: 'rgba(10,10,10,0.05)', text: '#5F5E59' },
  cancelled: { bg: 'rgba(180,35,24,0.08)',  text: '#B42318' },
}

// ── Address ───────────────────────────────────────
export interface Address {
  id: string
  user_id: string
  label: string
  full_name: string
  phone: string | null
  street: string
  city: string
  postal_code: string | null
  country: string
  is_default: boolean
  created_at: string
}

// ── Order ─────────────────────────────────────────
export type OrderStatus = 'new' | 'accepted' | 'processing' | 'shipped' | 'completed' | 'cancelled'
export type PaymentMethod = 'card' | 'cod' | 'in_person'

export interface OrderItem {
  id: string
  order_id: string
  listing_id: string | null
  listing_title: string
  listing_price: number
  listing_image: string | null
  quantity: number
  created_at: string
}

export interface Order {
  id: string
  listing_id: string
  shop_id: string
  buyer_id: string
  listing_title: string
  listing_price: number
  listing_image: string | null
  quantity: number
  total_amount: number
  payment_method: PaymentMethod
  buyer_phone: string | null
  stripe_payment_intent_id: string | null
  platform_fee: number | null
  seller_amount: number | null
  shipping_address: Address | null
  needs_invoice: boolean
  status: OrderStatus
  notes: string | null
  tracking_number: string | null
  created_at: string
  updated_at: string
  completed_at: string | null
  // Joins
  listing?: Listing
  shop?: Shop
  buyer?: Profile
  items?: OrderItem[]
}

// ── Messages ──────────────────────────────────────
export interface Conversation {
  id: string
  listing_id: string | null
  shop_id: string
  buyer_id: string
  last_message: string | null
  last_message_at: string | null
  buyer_unread: number
  seller_unread: number
  created_at: string
  // Joins
  listing?: Listing
  shop?: Shop
  buyer?: Profile
}

export interface Message {
  id: string
  conversation_id: string
  sender_id: string
  content: string
  is_read: boolean
  created_at: string
  // Joins
  sender?: Profile
}

// ── Review ────────────────────────────────────────
export interface Review {
  id: string
  order_id: string
  listing_id: string
  shop_id: string
  reviewer_id: string
  rating: number
  comment: string | null
  created_at: string
  // Joins
  reviewer?: Profile
}

// ── UI helpers ────────────────────────────────────
export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  new:        'Нова',
  accepted:   'Приета',
  processing: 'Обработва се',
  shipped:    'Изпратена',
  completed:  'Завършена',
  cancelled:  'Отменена',
}

export const ORDER_STATUS_COLORS: Record<OrderStatus, { bg: string; text: string }> = {
  new:        { bg: 'rgba(10,10,10,0.05)',  text: '#0A0A0A' },
  accepted:   { bg: 'rgba(122,90,30,0.10)',  text: '#7A5A1E' },
  processing: { bg: 'rgba(138,90,0,0.10)',   text: '#8A5A00' },
  shipped:    { bg: 'rgba(30,79,184,0.08)',   text: '#1E4FB8' },
  completed:  { bg: 'rgba(31,122,77,0.10)',    text: '#1F7A4D' },
  cancelled:  { bg: 'rgba(180,35,24,0.08)',    text: '#B42318' },
}

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  card: 'С карта',
  cod: 'Наложен платеж',
  in_person: 'Лично предаване',
}

export const CONDITION_LABELS: Record<ListingCondition, string> = {
  new: 'Ново',
  used: 'Употребявано',
  refurbished: 'Обновено',
}
