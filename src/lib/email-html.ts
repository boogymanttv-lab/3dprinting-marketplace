import sanitizeHtml from 'sanitize-html'
import { EMAIL_HTML_PREFIX, escapeCampaignText, renderCampaignBody, CAMPAIGN_BODY_LIMIT } from './marketing-content'

const tags = ['p','br','div','span','h1','h2','h3','h4','strong','b','em','i','u','ul','ol','li','table','thead','tbody','tr','th','td','a','hr','blockquote','img']
const baseStyles: Record<string,string> = {
  p: 'margin:0 0 12px;font-size:16px;line-height:1.5;color:#252525',
  div: 'margin:0 0 12px;font-size:16px;line-height:1.5;color:#252525',
  h1: 'margin:20px 0 10px;font-size:26px;line-height:1.25;color:#111111',
  h2: 'margin:18px 0 8px;font-size:21px;line-height:1.3;color:#111111',
  h3: 'margin:16px 0 8px;font-size:18px;line-height:1.35;color:#111111',
  h4: 'margin:14px 0 8px;font-size:16px;line-height:1.4;color:#111111',
  ul: 'margin:0 0 12px;padding-left:22px', ol: 'margin:0 0 12px;padding-left:22px',
  li: 'margin:0 0 4px;font-size:16px;line-height:1.5;color:#252525',
  table: 'width:100%;border-collapse:collapse;margin:8px 0 14px;font-size:15px;line-height:1.4',
  th: 'padding:8px 10px;text-align:left;background:#f4f2ed;border-bottom:1px solid #d8d2c5;color:#111111',
  td: 'padding:8px 10px;border-bottom:1px solid #e6e2d9;color:#252525',
  a: 'color:#6e501d;text-decoration:underline',
  hr: 'border:0;border-top:1px solid #d8d2c5;margin:16px 0',
  blockquote: 'margin:12px 0;padding:10px 14px;border-left:3px solid #a58145;background:#f6f4ef;color:#252525',
  img: 'max-width:100%;height:auto;border:0',
}
function safeUrl(value?: string) {
  try {
    const u = new URL(value ?? '')
    return u.protocol === 'https:' && !u.username && !u.password ? u : null
  } catch { return null }
}
function allowedImage(value?: string) {
  const u = safeUrl(value)
  if (!u || u.search || u.hash) return false
  if (u.origin === 'https://www.3dprintingbg.com' && /^\/icon-(192|512)\.png$/.test(u.pathname)) return true
  const origin = process.env.NEXT_PUBLIC_SUPABASE_URL
  return Boolean(origin && u.origin === origin && /^\/storage\/v1\/object\/public\/(ad-images|listing-images|shop-images)\/[^%]+\.(png|jpe?g|webp)$/i.test(u.pathname))
}

export function sanitizeEmailFragment(input: string, styled = false) {
  const clean = sanitizeHtml(input.slice(0, CAMPAIGN_BODY_LIMIT * 3), {
    allowedTags: tags,
    allowedAttributes: { '*': ['style'], a: ['href','style','data-email-cta'], img: ['src','alt','width','height','style'],
      td: ['colspan','rowspan','style'], th: ['colspan','rowspan','style'] },
    allowedSchemes: ['https'], allowProtocolRelative: false, parseStyleAttributes: false,
    nonTextTags: ['script','style','textarea','option','noscript','iframe','object','svg','math'],
    transformTags: {
      '*': (tag, attrs) => {
        const name = tag === 'b' ? 'strong' : tag === 'i' ? 'em' : tag
        const out: Record<string,string> = {}
        const align = /(?:^|;)\s*text-align\s*:\s*(left|center|right|justify)\s*(?:;|$)/i.exec(attrs.style ?? '')?.[1]?.toLowerCase()
          ?? (/^(left|center|right|justify)$/i.test(attrs.align ?? '') ? attrs.align.toLowerCase() : undefined)
        if (tag === 'a') {
          const url = safeUrl(attrs.href)
          if (url) out.href = url.href
          if (attrs['data-email-cta'] === 'true' && url) out['data-email-cta'] = 'true'
        }
        if (tag === 'img' && allowedImage(attrs.src)) {
          out.src = attrs.src; out.alt = (attrs.alt ?? '').slice(0,150)
          out.width = '36'; out.height = '36'
        }
        if (tag === 'td' || tag === 'th') {
          for (const key of ['colspan','rowspan']) if (/^[1-9]$/.test(attrs[key] ?? '')) out[key] = attrs[key]
        }
        const style = styled ? (out['data-email-cta'] ? 'display:inline-block;background:#111111;color:#ffffff;text-decoration:none;padding:11px 18px;border-radius:5px;font-weight:bold'
          : baseStyles[name] ?? '') : ''
        const styles = [style, align && ['p','div','h1','h2','h3','h4','td','th'].includes(name) ? 'text-align:' + align : ''].filter(Boolean).join(';')
        if (styles) out.style = styles
        return { tagName: name, attribs: out }
      },
    },
    exclusiveFilter: frame => (frame.tag === 'img' && !frame.attribs.src) ||
      (['p','div'].includes(frame.tag) && !frame.text.trim() && !frame.mediaChildren.length),
  })
  return clean.replace(/(<\/(?:p|div|h[1-4]|li|tr|table|ul|ol|blockquote)>)\s+(?=<)/gi, '$1').trim()
}

export function emailFragment(body: string, styled = false) {
  const rich = body.startsWith(EMAIL_HTML_PREFIX)
  const raw = rich ? body.slice(EMAIL_HTML_PREFIX.length) : renderCampaignBody(body, process.env.NEXT_PUBLIC_SUPABASE_URL)
  return sanitizeEmailFragment(raw, styled)
}
export function normalizeEmailBody(body: string) {
  if (!body.startsWith(EMAIL_HTML_PREFIX)) return body.slice(0,CAMPAIGN_BODY_LIMIT)
  return EMAIL_HTML_PREFIX + sanitizeEmailFragment(body.slice(EMAIL_HTML_PREFIX.length))
}
export function emailPlainText(body: string) {
  const html = emailFragment(body).replace(/<br\s*\/?>/gi,'\n').replace(/<\/(p|div|h[1-4]|li|tr|blockquote)>/gi,'\n')
  return sanitizeHtml(html, { allowedTags: [], allowedAttributes: {} })
    .replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;/g,"'")
    .replace(/\n{3,}/g,'\n\n').trim().slice(0,10000)
}

export function emailFrame(subject: string, fragment: string) {
  const title = escapeCampaignText(subject)
  return `<!doctype html><html lang="bg"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f4f3ef;font-family:Arial,Helvetica,sans-serif;color:#252525">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;background:#f4f3ef"><tr><td align="center" style="padding:20px 8px">
<table role="presentation" width="620" cellspacing="0" cellpadding="0" style="width:100%;max-width:620px;border-collapse:collapse;background:#ffffff;border:1px solid #e1dfd9"><tr><td style="padding:22px 24px 24px">
<table role="presentation" cellspacing="0" cellpadding="0" style="border-collapse:collapse"><tr><td style="padding:0 10px 12px 0;vertical-align:middle"><img src="https://www.3dprintingbg.com/icon-192.png" width="36" height="36" alt="" style="display:block;border:0"></td>
<td style="padding:0 0 12px;vertical-align:middle;font-size:20px;font-weight:bold;color:#111111">3DPrinting<span style="color:#99743a">BG</span></td></tr></table>
<div style="border-top:2px solid #b5975d;margin:0 0 16px"></div>
<h1 style="margin:0 0 14px;font-size:24px;line-height:1.3;color:#111111">${title}</h1>
${fragment}<!--email-footer-->
</td></tr></table></td></tr></table></body></html>`
}
