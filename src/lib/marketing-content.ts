export const CAMPAIGN_SUBJECT_LIMIT = 150
export const CAMPAIGN_BODY_LIMIT = 12000
export const EMAIL_HTML_PREFIX = '<!--3dprintingbg-email-html-->'

export function escapeCampaignText(text: string) {
  return text.replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]!)
}

function httpsUrl(value: string) {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && !url.username && !url.password ? url : null
  } catch { return null }
}

function inline(text: string): string {
  const pattern = /(\*\*[^*\n]+\*\*|__[^_\n]+__|\*[^*\n]+\*|\[[^\]\n]+\]\([^\s)]+\))/g
  return text.split(pattern).map(part => {
    if (part.startsWith('**') && part.endsWith('**')) return '<strong>' + escapeCampaignText(part.slice(2,-2)) + '</strong>'
    if (part.startsWith('__') && part.endsWith('__')) return '<u>' + escapeCampaignText(part.slice(2,-2)) + '</u>'
    if (part.startsWith('*') && part.endsWith('*')) return '<em>' + escapeCampaignText(part.slice(1,-1)) + '</em>'
    const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(part)
    const address = link && httpsUrl(link[2])
    if (link && address) return '<a href="' + escapeCampaignText(address.href) + '">' + escapeCampaignText(link[1]) + '</a>'
    return escapeCampaignText(part)
  }).join('')
}

export function renderCampaignBody(message: string, storageOrigin?: string) {
  const output: string[] = []
  const lines = message.slice(0, CAMPAIGN_BODY_LIMIT).split(/\r?\n/)
  let list: 'ul'|'ol'|null = null
  function flush() { if (list) { output.push('</' + list + '>'); list = null } }
  const cells = (line: string) => line.trim().replace(/^\||\|$/g,'').split('|').map(x => x.trim())
  for (let i=0; i<lines.length; i++) {
    const line = lines[i].trim()
    if (!line) { flush(); continue }
    const item = /^(?:([-*+])\s+|(\d+)\.\s+)(.+)$/.exec(line)
    if (item) {
      const kind = item[2] ? 'ol' : 'ul'
      if (list !== kind) { flush(); list = kind; output.push('<' + kind + '>') }
      output.push('<li>' + inline(item[3]) + '</li>'); continue
    }
    flush()
    const heading = /^(#{1,6})\s+(.+)$/.exec(line)
    if (heading) { const tag = heading[1].length <= 2 ? 'h3' : 'h4'; output.push('<' + tag + '>' + inline(heading[2]) + '</' + tag + '>'); continue }
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(line)) { output.push('<hr>'); continue }
    if (line.includes('|') && i+1 < lines.length && /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(lines[i+1])) {
      output.push('<table><thead><tr>' + cells(line).map(x => '<th>' + inline(x) + '</th>').join('') + '</tr></thead><tbody>')
      i++
      while (i+1 < lines.length && lines[i+1].includes('|') && lines[i+1].trim()) {
        i++; output.push('<tr>' + cells(lines[i]).map(x => '<td>' + inline(x) + '</td>').join('') + '</tr>')
      }
      output.push('</tbody></table>'); continue
    }
    const action = /^\[Бутон: ([^\]]+)\]\(([^)]+)\)$/.exec(line)
    const target = action && httpsUrl(action[2])
    if (action && target) { output.push('<p><a data-email-cta="true" href="' + escapeCampaignText(target.href) + '">' + escapeCampaignText(action[1]) + '</a></p>'); continue }
    const image = /^!\[([^\]]*)\]\(([^)]+)\)$/.exec(line)
    const src = image && httpsUrl(image[2])
    if (image && src && src.origin === storageOrigin && !src.search && !src.hash &&
      /^\/storage\/v1\/object\/public\/(?:ad-images|listing-images|shop-images)\/[^%]+\.(?:png|jpe?g|webp)$/i.test(src.pathname)) {
      output.push('<p><img alt="' + escapeCampaignText(image[1]) + '" src="' + escapeCampaignText(src.href) + '"></p>'); continue
    }
    if (line.startsWith('> ')) { output.push('<blockquote>' + inline(line.slice(2)) + '</blockquote>'); continue }
    output.push('<p>' + inline(line) + '</p>')
  }
  flush()
  return output.join('')
}
