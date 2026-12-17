import { mfgContext, mfgResponse, must, runMatching } from '@/lib/manufacturing/server'
import { parseRequestSpec } from '@/lib/manufacturing/spec'
import { MfgHttpError } from '@/lib/manufacturing/server'

export const dynamic = 'force-dynamic'
export const maxDuration = 30
/** Creates a production request with the full specification (the user's own session inserts it, so the existing RLS, rate limit and state guard apply), then ranks the manufacturers once.
 *  Files are attached afterwards through /files (they need the request id). */
export async function POST(request: Request) {
  return mfgResponse(async () => {
    const { user, supabase, admin } = await mfgContext()
    const parsed = parseRequestSpec(await request.json().catch(() => null))
    if (!parsed.ok) throw new MfgHttpError(400, 'Невалидно поле: ' + parsed.error)
    const s = parsed.value
    const row = must(await supabase.from('requests').insert({
      buyer_id: user.id, category_id: s.category_id, title: s.title, description: s.description, quantity: s.quantity, budget_min: s.budget_min, budget_max: s.budget_max, currency: 'EUR',
      city: s.city, deadline: s.deadline, kind: 'manufacturing', technology: s.technology, material: s.material, color: s.color, quality: s.quality, finishing: s.finishing,
      size_x_mm: s.size_x_mm, size_y_mm: s.size_y_mm, size_z_mm: s.size_z_mm, delivery: s.delivery, needs_modeling: s.needs_modeling,
    }).select('id').single())!
    const matched = await runMatching(admin, row.id).catch(() => 0)
    return { id: row.id, matched }
  }, 201)
}
