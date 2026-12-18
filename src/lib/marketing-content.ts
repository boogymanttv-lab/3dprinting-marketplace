export const CAMPAIGN_SUBJECT_LIMIT = 150
export const CAMPAIGN_BODY_LIMIT = 12000

export function escapeCampaignText(text: string) {
  return text.replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]!)
}

function httpsUrl(value: string) {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && !url.username && !url.password ? url : null
  } catch {
    return null
  }
}

function inline(text: string): string {
  return text.split(/(\*\*[^*]+\*\*|\[[^\]\n]+\]\([^\s)]+\))/g).map(part => {
    if (part.startsWith('**') && part.endsWith('**')) return '<strong>' + escapeCampaignText(part.slice(2, -2)) + '</strong>'
    const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(part)
    const address = link && httpsUrl(link[2])
    if (link && address) return '<a href="' + escapeCampaignText(address.href) + '">' + escapeCampaignText(link[1]) + '</a>'
    return escapeCampaignText(part)
  }).join('')
}

export function renderCampaignBody(message: string, storageOrigin?: string) {
  const output: string[] = []
  let list: string[] = []
  function flush() {
    if (!list.length) return
    output.push('<ul>' + list.join('') + '</ul>')
    list = []
  }
  for (const raw of message.slice(0, CAMPAIGN_BODY_LIMIT).split(/\r?\n/)) {
    const line = raw.trim()
    if (line.startsWith('- ')) { list.push('<li>' + inline(line.slice(2)) + '</li>'); continue }
    flush()
    if (!line) { output.push('<br>'); continue }
    if (line.startsWith('## ')) { output.push('<h3>' + inline(line.slice(3)) + '</h3>'); continue }
    const action = /^\[Бутон: ([^\]]+)\]\(([^)]+)\)$/.exec(line)
    const target = action && httpsUrl(action[2])
    if (action && target) {
      output.push('<p><a style="display:inline-block;padding:10px 18px;background:#17252b;color:white;border-radius:6px" href="' +
        escapeCampaignText(target.href) + '">' + escapeCampaignText(action[1]) + '</a></p>')
      continue
    }
    const image = /^!\[([^\]]*)\]\(([^)]+)\)$/.exec(line)
    const src = image && httpsUrl(image[2])
    if (image && src && src.origin === storageOrigin && !src.search && !src.hash &&
      /^\/storage\/v1\/object\/public\/(?:ad-images|listing-images|shop-images)\/[^%]+\.(?:png|jpe?g|webp)$/i.test(src.pathname)) {
      output.push('<p><img style="max-width:100%;height:auto" alt="' + escapeCampaignText(image[1]) +
        '" src="' + escapeCampaignText(src.href) + '"></p>')
      continue
    }
    output.push('<p>' + (image ? escapeCampaignText(line) : inline(line)) + '</p>')
  }
  flush()
  return output.join('')
}
