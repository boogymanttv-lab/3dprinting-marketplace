// Public, bounded search. Only allow Unicode words into PostgREST filter expressions.
export type SearchGroup = 'listing' | 'store' | 'category'
export type SearchHit = { id: string; label: string; href: string; kind: SearchGroup; detail?: string }
const vocabulary = [
  ['pla', 'пла'], ['petg', 'петг'], ['abs', 'абс'], ['tpu', 'тпу'],
  ['fdm', 'фдм', 'филамент', 'filament'], ['resin', 'смола', 'смоли', 'sla', 'msla'],
  ['printer', 'принтер', 'принтери', 'printers'], ['printing', 'печат', 'принтиране', 'print'],
  ['service', 'services', 'услуга', 'услуги'], ['filament', 'филаменти', 'филамент'],
]
function distance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j-1]+1, prev[j]+1, prev[j-1]+(a[i-1] === b[j-1] ? 0 : 1))
    prev = next
  }
  return prev[b.length]
}
export function searchTerms(input: string): string[] {
  const words = input.toLocaleLowerCase('bg').match(/[\p{L}\p{N}]+/gu)?.slice(0, 4) ?? []
  const terms = new Set(words.filter(w => w.length >= 2 && w.length <= 40))
  for (const word of words) {
    const group = vocabulary.find(g => g.includes(word)) ??
      (word.length >= 4 ? vocabulary.find(g => g.some(t => Math.abs(t.length-word.length) <= 1 && distance(t, word) === 1)) : undefined)
    if (group) for (const term of group) terms.add(term)
  }
  return [...terms].slice(0, 12)
}
export function relevance(label: string, terms: string[], original: string): number {
  const text = label.toLocaleLowerCase('bg')
  const q = original.trim().toLocaleLowerCase('bg')
  return (text === q ? 100 : text.startsWith(q) ? 70 : text.includes(q) ? 50 : 0) +
    Math.min(20, terms.filter(t => text.includes(t)).length * 3)
}
export function rankHits(hits: SearchHit[], terms: string[], q: string): SearchHit[] {
  return [...new Map(hits.map(hit => [hit.kind + ':' + hit.id, hit])).values()]
    .sort((a,b) => relevance(b.label, terms, q)-relevance(a.label, terms, q) || a.label.localeCompare(b.label, 'bg'))
}
