import { documentPlainText } from './documentHtml.ts'
import type { PracticeDocumentBranding } from './practiceDocumentBranding.ts'
import type { PracticeResource } from './resources.ts'

const pageWidth = 595
const pageHeight = 842
const margin = 48

function ascii(value: string) {
  return value.normalize('NFKD').replace(/[^\x20-\x7E]/g, '')
}

function escapePdfText(value: string) {
  return ascii(value).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')
}

function wrapText(value: string, maxChars: number) {
  const words = ascii(value || '').split(/\s+/).filter(Boolean)
  const lines: string[] = []
  let current = ''
  words.forEach((word) => {
    const next = current ? `${current} ${word}` : word
    if (next.length > maxChars && current) {
      lines.push(current)
      current = word
    } else {
      current = next
    }
  })
  if (current) lines.push(current)
  return lines.length ? lines : ['']
}

function hexToPdfRgb(value: string | undefined, fallback: string) {
  const match = value?.trim().match(/^#([0-9a-f]{6})$/i)
  if (!match) return fallback
  return [0, 2, 4]
    .map((offset) => (Number.parseInt(match[1].slice(offset, offset + 2), 16) / 255).toFixed(3))
    .join(' ')
}

function drawText(text: string, x: number, y: number, size = 10, font = 'F1') {
  return `BT /${font} ${size} Tf ${x} ${y} Td (${escapePdfText(text)}) Tj ET\n`
}

function createPdfBytes(pages: string[]) {
  const objects: string[] = []
  objects.push('<< /Type /Catalog /Pages 2 0 R >>')
  const pageObjectIds = pages.map((_, index) => 5 + index * 2)
  objects.push(`<< /Type /Pages /Kids [${pageObjectIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`)
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>')
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>')

  pages.forEach((page, index) => {
    const pageId = 5 + index * 2
    const contentId = pageId + 1
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentId} 0 R >>`)
    objects.push(`<< /Length ${page.length} >>\nstream\n${page}endstream`)
  })

  let pdf = '%PDF-1.4\n'
  const offsets = [0]
  objects.forEach((object, index) => {
    offsets.push(pdf.length)
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`
  })
  const xrefOffset = pdf.length
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  offsets.slice(1).forEach((offset) => {
    pdf += `${String(offset).padStart(10, '0')} 00000 n \n`
  })
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`
  return new TextEncoder().encode(pdf)
}

export function resourcePdfFilename(title: string) {
  return `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') || 'resource'}.pdf`
}

export function buildResourceDocumentPdfBytes(
  resource: Pick<PracticeResource, 'title' | 'description' | 'body_html' | 'body_text'>,
  branding: PracticeDocumentBranding,
) {
  const primary = hexToPdfRgb(branding.primaryColour, '0.137 0.090 0.435')
  const accent = hexToPdfRgb(branding.accentColour, '1 0.510 0.278')
  const body = documentPlainText(resource.body_html) || resource.body_text || ''
  const paragraphs = [
    resource.description?.trim() || '',
    ...body.split(/(?<=\.)\s+/),
  ].filter(Boolean)

  const pages: string[] = []
  let content = ''
  let y = pageHeight - margin

  const startPage = () => {
    content = `${accent} rg ${margin} ${pageHeight - 28} ${pageWidth - margin * 2} 6 re f\n`
    content += `${primary} rg ${drawText(branding.practiceName || 'Practice', margin, pageHeight - 52, 11, 'F2')}0 0 0 rg `
    y = pageHeight - 78
  }

  const ensureSpace = (needed: number) => {
    if (y - needed > 56) return
    pages.push(content)
    startPage()
  }

  startPage()
  wrapText(resource.title || 'Document', 62).forEach((line) => {
    ensureSpace(22)
    content += `${primary} rg ${drawText(line, margin, y, 16, 'F2')}0 0 0 rg `
    y -= 20
  })
  y -= 8

  paragraphs.forEach((paragraph) => {
    wrapText(paragraph, 88).forEach((line) => {
      ensureSpace(16)
      content += drawText(line, margin, y, 10)
      y -= 14
    })
    y -= 6
  })

  const contact = [branding.phone, branding.email, branding.website].filter(Boolean).join(' | ')
  content += `0.78 0.78 0.88 RG ${margin} 42 m ${pageWidth - margin} 42 l S\n`
  content += drawText(branding.practiceName || 'Practice', margin, 28, 8, 'F2')
  if (contact) content += drawText(contact, margin, 16, 8)
  content += drawText('Powered by AlliDesk', 430, 16, 8)
  pages.push(content)

  return createPdfBytes(pages)
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.append(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}
