import { NextResponse } from 'next/server'

// Public Econt nomenclature. Keep the upstream URL fixed and return only
// delivery-point fields, never contact details or the raw response.
type EcontOffice = {
  code?: string
  name?: string
  isAPS?: boolean
  address?: { fullAddress?: string; city?: { name?: string } }
}

export async function GET() {
  try {
    const response = await fetch('https://ee.econt.com/services/Nomenclatures/NomenclaturesService.getOffices.json', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ countryCode: 'BGR', showCargoReceptions: true, showLC: true }),
      next: { revalidate: 3600 },
      signal: AbortSignal.timeout(20000),
    })
    if (!response.ok) throw new Error('Econt unavailable')
    const data: { offices?: EcontOffice[] } = await response.json()
    if (!Array.isArray(data.offices) || !data.offices.length) throw new Error('Invalid nomenclature')
    const offices = data.offices.flatMap(o => {
      if (!o.code || !o.name || !o.address?.fullAddress) return []
      return [{ code: o.code, name: o.name, city: o.address.city?.name ?? '', address: o.address.fullAddress, locker: !!o.isAPS }]
    })
    if (!offices.length) throw new Error('Empty nomenclature')
    return NextResponse.json({ offices }, { headers: { 'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400' } })
  } catch {
    return NextResponse.json({ error: 'Списъкът на Еконт временно е недостъпен.' }, { status: 503 })
  }
}
