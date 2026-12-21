import { NextResponse } from 'next/server'

type SpeedyOffice = {
  id?: number
  name?: string
  type?: string
  pickUpAllowed?: boolean
  address?: { fullAddressString?: string }
}

type Office = { code: string; name: string; city: string; address: string; locker: boolean }
let cached: { until: number; offices: Office[] } | undefined
let pending: Promise<Office[]> | undefined

async function loadOffices(userName: string, password: string): Promise<Office[]> {
  const response = await fetch('https://api.speedy.bg/v1/location/office', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userName, password, language: 'BG', countryId: 100 }),
    cache: 'no-store',
    signal: AbortSignal.timeout(20000),
  })
  if (!response.ok) throw new Error('Speedy unavailable')
  const data: { offices?: SpeedyOffice[]; error?: unknown } = await response.json()
  if (data.error || !Array.isArray(data.offices) || !data.offices.length) throw new Error('Invalid nomenclature')
  const offices = data.offices.flatMap(o => {
    if (!o.id || !o.name || !o.address?.fullAddressString || o.pickUpAllowed === false) return []
    return [{ code: String(o.id), name: o.name, city: '', address: o.address.fullAddressString, locker: o.type === 'APT' }]
  })
  if (!offices.length) throw new Error('Empty nomenclature')
  return offices
}

export async function GET() {
  const userName = process.env.SPEEDY_API_USERNAME
  const password = process.env.SPEEDY_API_PASSWORD
  if (!userName || !password) return NextResponse.json({ configured: false })
  try {
    if (!cached || cached.until < Date.now()) {
      pending ??= loadOffices(userName, password).finally(() => { pending = undefined })
      const offices = await pending
      cached = { offices, until: Date.now() + 3600000 }
    }
    return NextResponse.json({ configured: true, offices: cached.offices }, {
      headers: { 'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400' },
    })
  } catch {
    return NextResponse.json({ configured: true, error: 'Списъкът на Спиди временно е недостъпен.' }, { status: 503 })
  }
}
