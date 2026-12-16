// Removing a listing: hard delete only when nothing refers to it, otherwise archive (is_active=false).
// Several foreign keys to listings are NO ACTION (order_items, conversations, request_offers,
// billing_checkouts.stock_listing_id), so deleting a listing with history would fail. Orders keep
// their own title/price snapshot, so archiving preserves history and financial records.

export type ListingRemoval = 'deleted' | 'archived' | 'not_found'

type Db = {
  from(table: string): any // eslint-disable-line @typescript-eslint/no-explicit-any
}

// Tables that reference listings and must keep their history, with the referencing column.
export const LISTING_REFERENCES: ReadonlyArray<readonly [string, string]> = [
  ['order_items', 'listing_id'],
  ['orders', 'listing_id'],
  ['billing_checkouts', 'stock_listing_id'],
  ['conversations', 'listing_id'],
  ['request_offers', 'listing_id'],
  ['reviews', 'listing_id'],
  ['service_orders', 'listing_id'],
]

export const LISTING_REMOVAL_MESSAGES: Record<ListingRemoval | 'error', string> = {
  deleted: 'Обявата е изтрита.',
  archived: 'Обявата има свързани поръчки или разговори и не може да бъде изтрита окончателно, за да се запази историята. Архивирахме я: вече е в раздел „Архивирана“, скрита е от сайта и не заема място от лимита, а поръчките и плащанията остават непроменени.',
  not_found: 'Обявата не е намерена.',
  error: 'Не успяхме да премахнем обявата. Опитай отново след малко.',
}

export const LISTING_CONFIRMATION =
  'Изтриване на обявата? Ако няма свързани поръчки, тя се изтрива окончателно. Ако има, ще бъде само архивирана (раздел „Архивирана“), а историята на поръчките и плащанията се запазва.'

async function hasReferences(db: Db, listingId: string) {
  for (const [table, column] of LISTING_REFERENCES) {
    const { count, error } = await db.from(table).select('id', { count: 'exact', head: true }).eq(column, listingId)
    if (error) throw error
    if ((count ?? 0) > 0) return true
  }
  return false
}

// `shopId` restricts the operation to one shop (owner path); admins pass null.
export async function removeListing(db: Db, listingId: string, shopId: string | null): Promise<ListingRemoval> {
  let lookup = db.from('listings').select('id').eq('id', listingId)
  if (shopId) lookup = lookup.eq('shop_id', shopId)
  const { data: listing, error: lookupError } = await lookup.maybeSingle()
  if (lookupError) throw lookupError
  if (!listing) return 'not_found'

  const archive = async (): Promise<ListingRemoval> => {
    // Archiving must NOT touch moderation_status: clearing it would let an owner undo a moderator's flag
    // (archive, then re-activate). A flagged listing stays flagged until a moderator approves it; archived_at (005F)
    // is what makes the listing show as "Архивирана" instead of "За редакция".
    let update = db.from('listings').update({ is_active: false, archived_at: new Date().toISOString() }).eq('id', listingId)
    if (shopId) update = update.eq('shop_id', shopId)
    const { error } = await update
    if (error) throw error
    return 'archived'
  }

  if (await hasReferences(db, listingId)) return archive()

  let remove = db.from('listings').delete().eq('id', listingId)
  if (shopId) remove = remove.eq('shop_id', shopId)
  const { error } = await remove
  if (!error) return 'deleted'
  // A reference appeared between the check and the delete (foreign_key_violation): keep history.
  if (error.code === '23503') return archive()
  throw error
}
