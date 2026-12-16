// Browser side of the cache synchronisation (see cache-sync.ts). Called after the seller's browser has saved a listing
// directly to the database. Awaited, so the page the seller opens next is already rebuilt; a failure is ignored on purpose
// (the data is saved; the cached pages then refresh on their normal interval).
export async function syncListingCaches(listingId: string): Promise<void> {
  try {
    await fetch('/api/listings/sync', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ listingId }), keepalive: true,
    })
  } catch { /* best effort */ }
}

// The shop's public data was saved from the browser (settings page): rebuild the shop and listing pages.
export async function syncShopCaches(): Promise<void> {
  try {
    await fetch('/api/listings/sync', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ shop: true }), keepalive: true,
    })
  } catch { /* best effort */ }
}
