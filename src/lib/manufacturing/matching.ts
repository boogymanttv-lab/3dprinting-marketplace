/** Mission 006: deterministic Smart Matching. Pure function: the same request and shops always give the same ranking. No AI, no prices, nothing invented:
 *  - hard filters remove shops that cannot do the job (do not take custom orders, unavailable, wrong technology/material, a model that cannot fit),
 *  - unknown facts are never turned into good news (unknown size is only "to confirm", a shop with fewer than 3 reviews gets a neutral reputation score and says so). */
import type { Availability } from './spec'

export interface MatchRequest {
  technology: string | null; material: string | null; finishing: string[]; needs_modeling: boolean
  size_x_mm: number | null; size_y_mm: number | null; size_z_mm: number | null
  quantity: number; city: string | null; delivery: 'courier' | 'pickup' | 'either' | null; deadline: string | null
}
export interface MatchShop {
  shop_id: string; is_active: boolean; city: string | null; rating: number | null; review_count: number
  accepts_custom: boolean; admin_disabled: boolean; technologies: string[]; materials: string[]; services: string[]
  max_x_mm: number | null; max_y_mm: number | null; max_z_mm: number | null; capacity_per_week: number | null
  availability: Availability; lead_days_min: number | null; lead_days_max: number | null
}
export interface MatchResult { shop_id: string; score: number; reasons: string[]; warnings: string[] }

export const MIN_REVIEWS_FOR_RATING = 3
const norm = (s: string | null) => (s ?? '').trim().toLocaleLowerCase('bg').replace(/^(гр\.?|с\.?)\s*/, '')

/** Does a part of size a×b×c fit a build volume X×Y×Z in any orientation? */
export function fitsVolume(part: [number, number, number], vol: [number, number, number]): boolean {
  const p = [...part].sort((a, b) => a - b); const v = [...vol].sort((a, b) => a - b)
  return p[0] <= v[0] && p[1] <= v[1] && p[2] <= v[2]
}

export function daysUntil(deadline: string | null, now: Date): number | null {
  if (!deadline) return null
  const d = new Date(`${deadline}T00:00:00Z`).getTime(); if (Number.isNaN(d)) return null
  const start = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  return Math.round((d - start) / 86400000)
}

export function matchShop(req: MatchRequest, s: MatchShop, now: Date = new Date()): MatchResult | null {
  if (!s.is_active || !s.accepts_custom || s.admin_disabled || s.availability === 'unavailable') return null
  if (req.technology && !s.technologies.includes(req.technology)) return null
  if (req.material && !s.materials.includes(req.material)) return null
  if (req.needs_modeling && !s.services.includes('modeling')) return null
  const reasons: string[] = []; const warnings: string[] = []
  let score = 0

  if (req.material) { score += 20; reasons.push('Работи с желания материал') } else score += 20
  if (req.technology) { score += 20; reasons.push('Има желаната технология') } else score += 20

  const part = req.size_x_mm && req.size_y_mm && req.size_z_mm ? [req.size_x_mm, req.size_y_mm, req.size_z_mm] as [number, number, number] : null
  const vol = s.max_x_mm && s.max_y_mm && s.max_z_mm ? [s.max_x_mm, s.max_y_mm, s.max_z_mm] as [number, number, number] : null
  if (part && vol) {
    if (!fitsVolume(part, vol)) return null
    score += 15; reasons.push('Размерите се събират в работния обем')
  } else if (part && !vol) { score += 6; warnings.push('Максималните размери на производителя не са посочени — потвърди преди поръчка') } else score += 10

  if (s.availability === 'available') { score += 10; reasons.push('Приема поръчки') } else { score += 5; warnings.push('Ограничен капацитет') }
  if (s.capacity_per_week != null && req.quantity > s.capacity_per_week && s.capacity_per_week > 0) warnings.push('Количеството надвишава посочения седмичен капацитет')

  const left = daysUntil(req.deadline, now)
  if (left === null) score += 7
  else if (s.lead_days_min == null && s.lead_days_max == null) { score += 4; warnings.push('Срокът на производителя не е посочен') }
  else if (s.lead_days_max != null && left >= s.lead_days_max) { score += 10; reasons.push('Обичайният срок е в рамките на желания') }
  else if (s.lead_days_min != null && left >= s.lead_days_min) { score += 6; warnings.push('Срокът е възможен, но стегнат') }
  else { score += 0; warnings.push('Желаният срок може да е прекалено кратък') }

  const sameCity = !!req.city && norm(req.city) === norm(s.city)
  if (sameCity) { score += 10; reasons.push('Същият град') }
  else if (req.delivery === 'pickup') { warnings.push('Лично вземане в друг град') } else score += 4

  if (s.review_count >= MIN_REVIEWS_FOR_RATING && s.rating != null) { score += Math.round((Math.max(0, Math.min(5, s.rating)) / 5) * 10); reasons.push(`Оценка ${s.rating.toFixed(1)} от ${s.review_count} отзива`) }
  else { score += 5; warnings.push('Още няма достатъчно отзиви') }

  const wantsFinish = req.finishing.length === 0 || req.finishing.every(f => s.services.includes(f))
  if (req.finishing.length) { if (wantsFinish) { score += 5; reasons.push('Предлага желаното довършване') } else warnings.push('Не предлага цялото желано довършване') } else score += 5

  return { shop_id: s.shop_id, score: Math.max(0, Math.min(100, score)), reasons, warnings }
}

/** Ranking: score desc, then more reasons, then shop id (stable and reproducible). */
export function matchShops(req: MatchRequest, shops: MatchShop[], now: Date = new Date(), limit = 20): MatchResult[] {
  return shops.map(s => matchShop(req, s, now)).filter((m): m is MatchResult => m !== null)
    .sort((a, b) => b.score - a.score || b.reasons.length - a.reasons.length || a.shop_id.localeCompare(b.shop_id)).slice(0, limit)
}
