import { createHash, timingSafeEqual } from 'node:crypto'
import { NextResponse } from 'next/server'

// Mission 005I-C: one authorisation gate for every scheduled route.
//  - the route is OFF (404) when its feature flag is off or CRON_SECRET is missing/short: nothing is revealed about the secret or the route;
//  - otherwise `Authorization: Bearer $CRON_SECRET` is compared in constant time on SHA-256 digests (equal length, so not even the length leaks);
//  - nothing is cached and no secret ever appears in a response or a log.
// `legacy: true` keeps the contract of the older /api/cron/expire-plans (no flag; missing secret = 401, not 404).
export function cronGate(request: Request, options: { enabled?: boolean; legacy?: boolean } = {}): NextResponse | null {
  const headers = { 'Cache-Control': 'no-store' }
  const secret = process.env.CRON_SECRET
  const usable = Boolean(secret) && (options.legacy ? true : (secret as string).length >= 32)
  if (!options.legacy && (options.enabled === false || !usable)) return NextResponse.json({ error: 'Not found' }, { status: 404, headers })
  if (!usable || options.enabled === false) return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers })
  const digest = (value: string) => createHash('sha256').update(value).digest()
  const supplied = digest(request.headers.get('authorization') ?? '')
  if (!timingSafeEqual(supplied, digest('Bearer ' + secret))) return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers })
  return null
}

export const noStore = { 'Cache-Control': 'no-store' } as const
