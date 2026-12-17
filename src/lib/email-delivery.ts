// Mission 005I-C: how a failed e-mail send is treated. Pure functions (unit tested), no I/O.
//   deferred  : the provider said "not now" (rate limit, daily/monthly quota). The mail goes back to the queue WITHOUT using an attempt.
//   permanent : the provider rejected the message itself (validation). It is dead-lettered (state failed) instead of retried five times.
//   anything else is transient: retried with the queue's back-off under the SAME idempotency key (so a send the provider already accepted
//   but whose answer was lost is never delivered twice inside the provider's idempotency window).

export class MailDeferred extends Error {
  constructor(readonly until: Date, readonly reason: string) { super(reason) }
}
export class MailPermanent extends Error {}

export function nextUtcDay(now: Date, minutes = 5) {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, minutes))
}

// Resend answers { statusCode, name, message }. 429 has three names; the quota ones will not clear within minutes.
export function classifySendError(error: { statusCode?: number | null; name?: string } | null | undefined, now = new Date()): Error {
  const status = error?.statusCode ?? 0
  const name = error?.name ?? ''
  if (status === 429 || /quota|rate_limit/.test(name)) {
    if (/daily_quota/.test(name)) return new MailDeferred(nextUtcDay(now), 'daily quota')
    if (/monthly_quota/.test(name)) return new MailDeferred(new Date(now.getTime() + 6 * 3600_000), 'monthly quota')
    return new MailDeferred(new Date(now.getTime() + 2 * 60_000), 'rate limit')
  }
  if (status === 400 || status === 422 || /validation|invalid_(to|from|parameter|attachment)/.test(name)) return new MailPermanent('rejected by provider')
  return new Error('Email transport failed.')
}

// Recipient guard for controlled tests: while PRINTINGBG_EMAIL_ALLOWLIST is set, ONLY the listed addresses can receive mail from the workers.
// Everybody else is held (deferred), never sent and never marked as sent or failed. Unset or empty = no restriction.
export function recipientAllowed(to: string, env: NodeJS.ProcessEnv = process.env) {
  const list = (env.PRINTINGBG_EMAIL_ALLOWLIST ?? '').split(',').map(v => v.trim().toLowerCase()).filter(Boolean)
  return list.length === 0 || list.includes(to.trim().toLowerCase())
}

export function guardHoldUntil(now = new Date()) {
  return new Date(now.getTime() + 3600_000)
}

// Resend Free budget guard (100 mails/day for the whole account): the legal outbox may use at most PRINTINGBG_MAIL_DAILY_CAP mails per UTC day (default 40), leaving room
// for order and plan e-mails. Returns how many it may still send in this run; 0 = wait for the next UTC day (nothing is lost, rows stay pending).
export function mailDailyCap(env: NodeJS.ProcessEnv = process.env) {
  const parsed = Number(env.PRINTINGBG_MAIL_DAILY_CAP)
  return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : 40
}
// Account-wide ceiling for ALL workers together (legal + invoices + plan notices); the margin up to 100 is for order/status mails, which are sent directly and not counted.
export function mailTotalCap(env: NodeJS.ProcessEnv = process.env) {
  const parsed = Number(env.PRINTINGBG_MAIL_DAILY_TOTAL)
  return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : 80
}
export function mailBudget(sentToday: number, limit: number, env: NodeJS.ProcessEnv = process.env) {
  return Math.max(0, Math.min(limit, mailDailyCap(env) - sentToday))
}
