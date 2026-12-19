import { createHash } from 'node:crypto'
import { PDFDocument, rgb, type PDFFont } from 'pdf-lib'
import fontkit from '@pdf-lib/fontkit'
import { NOTO_LATIN_400, NOTO_CYRILLIC_400, NOTO_LATIN_700, NOTO_CYRILLIC_700 } from './fonts/noto'
import { eur } from './invoice-format'
import { readFile } from 'node:fs/promises'
import { BRAND } from '../brand'

// Mission 005J Phase 3b: PDF of an ISSUED document, built only from its immutable snapshot (numbers, parties, lines, amounts).
// No legal wording is invented: the tax regime is printed as configured, and a regime that is not confirmed says so.
export type PdfDoc = {
  number: string; doc_type: 'invoice' | 'credit_note'; issued_at: string; period_start: string; period_end: string; currency: string
  related_number?: string | null; tax_regime_code: string | null; net_cents: number; vat_cents: number; gross_cents: number
  issuer_snapshot: { name?: string; address?: string; tax_id?: string; vat_number?: string } | null
  recipient_snapshot: { name?: string; address?: string; tax_id?: string; vat_number?: string } | null
  lines: { line_no: number; description: string; amount_cents: number }[]
}

const isCyr = (ch: string) => /[\u0400-\u04FF]/.test(ch)
const b64 = (s: string) => Uint8Array.from(Buffer.from(s, 'base64'))

export async function renderDocumentPdf(d: PdfDoc): Promise<Uint8Array> {
  const pdf = await PDFDocument.create()
  pdf.registerFontkit(fontkit)
  pdf.setTitle(d.number); pdf.setProducer('3DPrintingBG'); pdf.setCreator('3DPrintingBG')
  pdf.setCreationDate(new Date(d.issued_at)); pdf.setModificationDate(new Date(d.issued_at)) // deterministic: same document => same bytes
  const f = { l4: await pdf.embedFont(b64(NOTO_LATIN_400), { subset: true }), c4: await pdf.embedFont(b64(NOTO_CYRILLIC_400), { subset: true }),
    l7: await pdf.embedFont(b64(NOTO_LATIN_700), { subset: true }), c7: await pdf.embedFont(b64(NOTO_CYRILLIC_700), { subset: true }) }
  let page = pdf.addPage([595.28, 841.89]); let y = 800
  // Keep the original rendering for previously issued documents without an archived PDF.
  if (new Date(d.issued_at).getTime() >= Date.parse('2026-12-19T15:00:00Z')) {
    const logo = await pdf.embedPng(await readFile(BRAND.pdfLogo))
    const logoSize = logo.scaleToFit(155, 37)
    page.drawImage(logo, { x: 50, y: y - logoSize.height, ...logoSize })
    y -= logoSize.height + 24
  }
  const text = (s: string, x: number, size = 10, bold = false, color = rgb(0.12, 0.08, 0)) => {
    let cx = x
    for (const run of (s.match(/[\u0400-\u04FF]+|[^\u0400-\u04FF]+/g) ?? [])) {
      const font: PDFFont = isCyr(run[0]) ? (bold ? f.c7 : f.c4) : (bold ? f.l7 : f.l4)
      const safe = [...run].filter(ch => { try { font.encodeText(ch); return true } catch { return false } }).join('')
      page.drawText(safe, { x: cx, y, size, font, color }); cx += font.widthOfTextAtSize(safe, size)
    }
  }
  const right = (s: string, xr: number, size = 10, bold = false) => {
    const w = [...(s.match(/[\u0400-\u04FF]+|[^\u0400-\u04FF]+/g) ?? [])].reduce((n, run) => n + (isCyr(run[0]) ? (bold ? f.c7 : f.c4) : (bold ? f.l7 : f.l4)).widthOfTextAtSize(run, size), 0)
    text(s, xr - w, size, bold)
  }
  const party = (title: string, p: PdfDoc['issuer_snapshot'], x: number) => {
    const save = y
    text(title, x, 8, true, rgb(0.45, 0.4, 0.3)); y -= 14
    for (const [label, v] of [['', p?.name], ['', p?.address], ['ЕИК/ТИН: ', p?.tax_id], ['ДДС №: ', p?.vat_number]] as const) if (v) { text(label + v, x, 10, label === '' && v === p?.name); y -= 13 }
    const used = y; y = save; return used
  }
  text(d.doc_type === 'invoice' ? 'Фактура' : 'Кредитно известие', 50, 20, true); right(d.number, 545, 14, true); y -= 22
  text(`Дата на издаване: ${d.issued_at.slice(0, 10)}`, 50); right(`Период: ${d.period_start} – ${d.period_end}`, 545); y -= 14
  if (d.related_number) { text(`Към фактура: ${d.related_number}`, 50); y -= 14 }
  y -= 12
  const a = party('ИЗДАТЕЛ', d.issuer_snapshot, 50), b = party('ПОЛУЧАТЕЛ', d.recipient_snapshot, 320); y = Math.min(a, b) - 14
  page.drawLine({ start: { x: 50, y }, end: { x: 545, y }, thickness: 0.6, color: rgb(0.8, 0.75, 0.65) }); y -= 16
  text('Описание', 50, 9, true); right('Сума (€)', 545, 9, true); y -= 16
  for (const l of d.lines) {
    if (y < 120) { page = pdf.addPage([595.28, 841.89]); y = 800 }
    text(l.description.slice(0, 90), 50); right(eur(l.amount_cents), 545); y -= 14
  }
  y -= 8; page.drawLine({ start: { x: 330, y }, end: { x: 545, y }, thickness: 0.6, color: rgb(0.8, 0.75, 0.65) }); y -= 16
  for (const [label, v, bold] of [['Нето', d.net_cents, false], ['ДДС', d.vat_cents, false], ['Общо', d.gross_cents, true]] as const) { text(label, 330, 10, bold); right(eur(v) + ' ' + d.currency.toUpperCase(), 545, 10, bold); y -= 15 }
  y -= 10; text(`Данъчен режим: ${d.tax_regime_code ?? '—'}`, 50, 8, false, rgb(0.45, 0.4, 0.3)); y -= 11
  if ((d.tax_regime_code ?? '').endsWith('_unconfirmed')) { text('Режимът е непотвърден — документът не е за счетоводно ползване, докато не бъде потвърден.', 50, 8, false, rgb(0.6, 0.2, 0.1)); y -= 11 }
  text('Генерирано от 3DPrintingBG', 50, 8, false, rgb(0.45, 0.4, 0.3))
  return pdf.save({ useObjectStreams: false })
}
export const pdfHash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
