import { sendQueuedMail } from './email'
import { sendWithBudget } from './email-budget'
import { recipientAllowed } from './email-delivery'
import { eligibleEmail } from './email-composition'

export async function sendAdminTest(email: string | undefined, subject: string, html: string, key: string) {
  if (!eligibleEmail(email) || !email || !recipientAllowed(email) || !/^[a-f0-9-]{36}$/i.test(key) ||
    process.env.VERCEL_ENV !== 'production' || !process.env.RESEND_API_KEY) throw new Error('Test unavailable')
  const id = 'admin-email-test/' + key
  const result = await sendWithBudget({ source: 'admin_email_test', priority: 'high', key: id, force: true },
    () => sendQueuedMail({ from: '3DPrintingBG <noreply@3dprintingbg.com>', to: email, subject: '[ТЕСТ] ' + subject, html }, id), x => x)
  if (!result) throw new Error('Unconfirmed delivery')
}
