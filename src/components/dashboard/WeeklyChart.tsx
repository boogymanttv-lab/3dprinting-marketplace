import { formatPrice } from '@/lib/utils'

export type WeekPoint = { start: Date; orders: number; amount: number }

/** Groups real orders into the last `weeks` calendar weeks (Monday start, local time). */
export function weeklySeries(rows: Array<{ created_at: string; total_amount: number | string; status: string }>, weeks = 12, now = new Date()): WeekPoint[] {
  const monday = new Date(now)
  monday.setHours(0, 0, 0, 0)
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7))
  const points: WeekPoint[] = []
  for (let i = weeks - 1; i >= 0; i--) {
    const start = new Date(monday)
    start.setDate(monday.getDate() - i * 7)
    points.push({ start, orders: 0, amount: 0 })
  }
  for (const row of rows) {
    if (row.status === 'cancelled') continue
    const at = new Date(row.created_at).getTime()
    for (let i = points.length - 1; i >= 0; i--) {
      if (at >= points[i].start.getTime()) {
        if (i === points.length - 1 || at < points[i + 1].start.getTime()) {
          points[i].orders += 1
          points[i].amount += Number(row.total_amount)
        }
        break
      }
    }
  }
  return points
}

const label = (date: Date) => date.toLocaleDateString('bg-BG', { day: 'numeric', month: 'short' })

/** Bar chart of orders per week with the amount in the tooltip and an accessible table. */
export function WeeklyChart({ points, title }: { points: WeekPoint[]; title: string }) {
  const max = Math.max(1, ...points.map(p => p.orders))
  const total = points.reduce((sum, p) => sum + p.orders, 0)
  return (
    <figure>
      <figcaption className="sr-only">{title}</figcaption>
      <div className="flex h-40 items-end gap-1.5" aria-hidden="true">
        {points.map(point => (
          <div key={point.start.toISOString()} className="group relative flex h-full flex-1 flex-col justify-end">
            <div
              className={point.orders > 0 ? 'mx-auto w-full max-w-10 rounded-t bg-ink transition-colors group-hover:bg-gold' : 'h-px bg-line'}
              style={point.orders > 0 ? { height: `${(point.orders / max) * 100}%` } : undefined}
            />
            <span className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 rounded-md bg-ink px-2 py-1 text-xs whitespace-nowrap text-white group-hover:block">
              {label(point.start)}: {point.orders} {point.orders === 1 ? 'поръчка' : 'поръчки'} · {formatPrice(point.amount)}
            </span>
          </div>
        ))}
      </div>
      <div className="mt-2 flex justify-between text-[11px] text-muted" aria-hidden="true">
        <span>{label(points[0].start)}</span>
        <span>{label(points[points.length - 1].start)}</span>
      </div>
      {total === 0 && <p className="mt-3 text-sm text-muted">Няма поръчки през този период.</p>}
      <div className="sr-only">
      <table>
        <caption>{title}</caption>
        <thead><tr><th scope="col">Седмица от</th><th scope="col">Поръчки</th><th scope="col">Сума</th></tr></thead>
        <tbody>
          {points.map(point => (
            <tr key={point.start.toISOString()}><td>{label(point.start)}</td><td>{point.orders}</td><td>{formatPrice(point.amount)}</td></tr>
          ))}
        </tbody>
      </table>
      </div>
    </figure>
  )
}
