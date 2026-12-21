export type MessageReceipt = { conversationId: string; unread: number; through: string | null }

// The recipient's counter covers the most recent incoming messages. A snapshot
// older than the message cannot establish that it was read.
export function isMessageRead(
  conversationId: string, createdAt: string, outgoingFromEnd: number, receipt: MessageReceipt | null,
): boolean {
  if (!receipt || receipt.conversationId !== conversationId || !receipt.through ||
    !Number.isInteger(receipt.unread) || receipt.unread < 0 || outgoingFromEnd < 1) return false
  const through = Date.parse(receipt.through)
  const created = Date.parse(createdAt)
  return Number.isFinite(through) && Number.isFinite(created) && through >= created && outgoingFromEnd > receipt.unread
}
