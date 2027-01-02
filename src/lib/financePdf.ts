type PdfLineItem = {
  columns: string[]
}

type PdfSection = {
  title: string
  rows: Array<[string, string]>
}

export type PdfDefinition = {
  title: string
  subtitle?: string
  documentNumber?: string
  generatedAt?: string
  sections: PdfSection[]
  table?: {
    headers: string[]
    rows: PdfLineItem[]
  }
  totals?: Array<[string, string]>
  footer?: string
  invoiceLayout?: {
    practiceName: string
    practiceDetails: string[]
    recipientName: string
    recipientDetails: string[]
    invoiceDate: string
    dueDate: string
    amountDue: string
    paymentDetails: string[]
    terms?: string
    accentColour?: string
    logoPosition?: 'top_left'
    invoiceTitle?: string
    practiceNumber?: string
    practitionerName?: string
    practitionerProfession?: string
    invoiceToName?: string
    invoiceToLines?: string[]
    patientName?: string
    patientDob?: string
    medicalAidLines?: string[]
    paymentReference?: string
    outstanding?: string
    compactLines?: Array<{
      code: string
      item: string
      type: string
      unitPrice: string
      quantity: string
      tax: string
      amount: string
    }>
  }
}

const pageWidth = 595
const pageHeight = 842
const margin = 48
const invoiceMargin = 28
const lineHeight = 15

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

function drawText(text: string, x: number, y: number, size = 10, font = 'F1') {
  return `BT /${font} ${size} Tf ${x} ${y} Td (${escapePdfText(text)}) Tj ET\n`
}

function drawColouredText(text: string, x: number, y: number, size: number, font: string, rgb: string) {
  return `${rgb} rg ${drawText(text, x, y, size, font)}0 0 0 rg `
}

function drawLine(x1: number, y1: number, x2: number, y2: number) {
  return `0.78 0.78 0.88 RG ${x1} ${y1} m ${x2} ${y2} l S\n`
}

function drawFillRect(x: number, y: number, width: number, height: number, rgb = '1 0.94 0.9') {
  return `${rgb} rg ${x} ${y} ${width} ${height} re f\n`
}

function addPage(pages: string[], current: string) {
  pages.push(current)
  return ''
}

function hexToPdfRgb(value: string | undefined, fallback = '0.13 0.55 0.55') {
  const match = value?.trim().match(/^#([0-9a-f]{6})$/i)
  if (!match) return fallback
  const hex = match[1]
  return [0, 2, 4]
    .map((offset) => (Number.parseInt(hex.slice(offset, offset + 2), 16) / 255).toFixed(3))
    .join(' ')
}

function addInvoiceSupportFooter(pageContent: string) {
  const allideskBlue = hexToPdfRgb('#281878')
  let footer = drawLine(invoiceMargin, 28, pageWidth - invoiceMargin, 28)
  footer += drawText('Powered by', 448, 14, 7)
  footer += drawColouredText('AlliDesk', 498, 14, 8, 'F2', allideskBlue)
  return pageContent + footer
}

function buildInvoicePages(definition: PdfDefinition) {
  const layout = definition.invoiceLayout
  if (!layout) return []

  const pages: string[] = []
  const accent = hexToPdfRgb(layout.accentColour, '0.133 0.086 0.447')
  const tableHeaders = ['Code', 'Item', 'Type', 'Unit price', 'Qty', 'Tax', 'Amount']
  const compactLines = layout.compactLines ?? (definition.table?.rows ?? []).map((row) => ({
    code: '',
    item: row.columns[0] ?? '',
    type: 'Service',
    unitPrice: row.columns[1] ?? '',
    quantity: row.columns[2] ?? '',
    tax: '',
    amount: row.columns[3] ?? '',
  }))
  const columnX = [invoiceMargin, 112, 250, 292, 360, 404, 468]
  const columnRight = [108, 246, 288, 356, 400, 464, pageWidth - invoiceMargin]
  let content = ''
  let y = 0

  const drawPageHeader = (continuation = false) => {
    content += drawFillRect(0, 818, pageWidth, 24, accent)
    content += drawColouredText(layout.practiceName, invoiceMargin, 826, 9, 'F2', '1 1 1')
    content += drawColouredText(`${layout.invoiceTitle || 'Tax Invoice'} # ${definition.documentNumber || ''}`.trim(), 330, 826, 9, 'F2', '1 1 1')

    if (!continuation) {
      content += drawColouredText('PRACTITIONER', invoiceMargin, 800, 6, 'F2', accent)
      content += drawText(layout.practitionerName || layout.practiceName, invoiceMargin, 788, 8, 'F2')
      if (layout.practitionerProfession) content += drawText(layout.practitionerProfession, invoiceMargin, 778, 7)
      if (layout.practiceNumber) content += drawText(`Practice Number ${layout.practiceNumber}`, invoiceMargin, 768, 7, 'F2')

      content += drawColouredText('PRACTICE', 200, 800, 6, 'F2', accent)
      content += drawText(wrapText(layout.practiceName, 28)[0], 200, 788, 8, 'F2')
      let practiceLineY = 778
      layout.practiceDetails.filter(Boolean).slice(0, 4).forEach((line) => {
        wrapText(line, 38).slice(0, 2).forEach((wrapped) => {
          content += drawText(wrapped, 200, practiceLineY, 7)
          practiceLineY -= 10
        })
      })

      content += drawColouredText('DATE', 430, 800, 6, 'F2', accent)
      content += drawText(layout.invoiceDate, 430, 788, 8, 'F2')
      content += drawText(`Due ${layout.dueDate}`, 430, 776, 7)

      const partyTop = 718
      content += drawColouredText('INVOICE TO', invoiceMargin, partyTop, 6, 'F2', accent)
      content += drawText(wrapText(layout.invoiceToName || layout.recipientName, 24)[0], invoiceMargin, partyTop - 12, 8, 'F2')
      ;(layout.invoiceToLines ?? layout.recipientDetails).filter(Boolean).slice(0, 3).forEach((line, index) => {
        content += drawText(wrapText(line, 26)[0], invoiceMargin, partyTop - 23 - index * 10, 7)
      })

      content += drawColouredText('PATIENT', 200, partyTop, 6, 'F2', accent)
      content += drawText(wrapText(layout.patientName || '', 22)[0], 200, partyTop - 12, 8, 'F2')
      if (layout.patientDob) content += drawText(`DOB: ${layout.patientDob}`, 200, partyTop - 23, 7)

      if (layout.medicalAidLines?.length) {
        content += drawColouredText('MEDICAL AID', 360, partyTop, 6, 'F2', accent)
        layout.medicalAidLines.filter(Boolean).slice(0, 4).forEach((line, index) => {
          content += drawText(wrapText(line, 32)[0], 360, partyTop - 12 - index * 10, 7)
        })
      }
      y = 662
    } else {
      content += drawText('Invoice continued', invoiceMargin, 800, 8)
      y = 784
    }

    content += drawLine(invoiceMargin, y + 8, pageWidth - invoiceMargin, y + 8)
    tableHeaders.forEach((header, index) => {
      content += drawColouredText(header.toUpperCase(), columnX[index], y, 6, 'F2', accent)
    })
    y -= 14
  }

  drawPageHeader()

  compactLines.forEach((row) => {
    const itemLines = wrapText(row.item, 22).slice(0, 2)
    const codeLines = wrapText(row.code, 16).slice(0, 2)
    const rowHeight = Math.max(16, Math.max(itemLines.length, codeLines.length) * 9 + 6)
    if (y - rowHeight < 150) {
      pages.push(addInvoiceSupportFooter(content))
      content = ''
      drawPageHeader(true)
    }
    content += drawLine(invoiceMargin, y + 6, pageWidth - invoiceMargin, y + 6)
    codeLines.forEach((line, index) => content += drawText(line, columnX[0], y - index * 9, 7, 'F2'))
    itemLines.forEach((line, index) => content += drawText(line, columnX[1], y - index * 9, 7))
    content += drawText(row.type, columnX[2], y, 7)
    content += drawText(row.unitPrice, Math.max(columnX[3], columnRight[3] - row.unitPrice.length * 3.6), y, 7)
    content += drawText(row.quantity, Math.max(columnX[4], columnRight[4] - row.quantity.length * 3.6), y, 7)
    content += drawText(row.tax, Math.max(columnX[5], columnRight[5] - row.tax.length * 3.6), y, 7)
    content += drawText(row.amount, Math.max(columnX[6], columnRight[6] - row.amount.length * 3.8), y, 7, 'F2')
    y -= rowHeight
  })

  if (y < 168) {
    pages.push(addInvoiceSupportFooter(content))
    content = ''
    drawPageHeader(true)
  }

  content += drawLine(invoiceMargin, y + 6, pageWidth - invoiceMargin, y + 6)
  const totals = definition.totals ?? []
  const totalsY = y - 12
  totals.forEach(([label, value], index) => {
    const lineY = totalsY - index * 11
    const isLast = index === totals.length - 1
    content += drawText(label, 400, lineY, isLast ? 8 : 7, 'F2')
    content += drawText(value, 500, lineY, isLast ? 8 : 7, 'F2')
  })

  content += drawColouredText('NOTES', invoiceMargin, totalsY, 6, 'F2', accent)
  layout.paymentDetails.filter(Boolean).slice(0, 6).forEach((line, index) => {
    content += drawText(line, invoiceMargin, totalsY - 12 - index * 9, 7)
  })
  if (layout.paymentReference) {
    content += drawText(layout.paymentReference, invoiceMargin, totalsY - 12 - Math.min(layout.paymentDetails.filter(Boolean).length, 6) * 9, 7, 'F2')
  }

  const terms = layout.terms || definition.footer
  if (terms) {
    wrapText(terms, 108).slice(0, 4).forEach((line, index) => {
      content += drawText(line, invoiceMargin, 52 - index * 9, 6)
    })
  }
  pages.push(addInvoiceSupportFooter(content))
  return pages
}

function createPdfBytes(pages: string[]) {
  const numberedPages = pages.map((page, index) => (
    page + drawText(`Page ${index + 1} of ${pages.length}`, 272, 14, 7)
  ))
  const objects: string[] = []
  objects.push('<< /Type /Catalog /Pages 2 0 R >>')
  const pageObjectIds = numberedPages.map((_, index) => 5 + index * 2)
  objects.push(`<< /Type /Pages /Kids [${pageObjectIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${numberedPages.length} >>`)
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>')
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>')

  numberedPages.forEach((page, index) => {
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

function createPdfFile(pages: string[], filename: string) {
  return new File([createPdfBytes(pages)], filename, { type: 'application/pdf' })
}

export function buildFinancialPdfBytes(definition: PdfDefinition) {
  const invoicePages = buildInvoicePages(definition)
  if (invoicePages.length) return createPdfBytes(invoicePages)
  return createPdfBytes(buildStandardPages(definition))
}

function buildStandardPages(definition: PdfDefinition) {
  const pages: string[] = []
  let content = ''
  let y = pageHeight - margin

  const ensureSpace = (needed = 42) => {
    if (y - needed > margin) return
    content = addPage(pages, content)
    y = pageHeight - margin
  }

  const write = (text: string, x = margin, size = 10, font = 'F1') => {
    content += drawText(text, x, y, size, font)
    y -= lineHeight
  }

  content += drawText(definition.title, margin, y, 30, 'F2')
  if (definition.documentNumber) content += drawText(definition.documentNumber, 400, y + 6, 11, 'F2')
  y -= 34
  if (definition.subtitle) {
    write(definition.subtitle, margin, 12, 'F2')
  }
  if (definition.generatedAt) {
    write(`Generated ${definition.generatedAt}`, margin, 9)
  }
  content += drawLine(margin, y, pageWidth - margin, y)
  y -= 24

  definition.sections.forEach((section) => {
    ensureSpace(80)
    write(section.title, margin, 13, 'F2')
    y -= 3
    section.rows.forEach(([label, value]) => {
      ensureSpace(28)
      content += drawText(label, margin, y, 8, 'F2')
      wrapText(value || 'Not set', 58).slice(0, 3).forEach((line, index) => {
        content += drawText(line, margin + 130, y - (index * 12), 9)
      })
      y -= Math.max(lineHeight, wrapText(value || 'Not set', 58).slice(0, 3).length * 12)
    })
    y -= 10
  })

  if (definition.table) {
    ensureSpace(90)
    content += drawFillRect(margin, y - 18, pageWidth - margin * 2, 24)
    const widths = [74, 82, 210, 70, 72]
    let x = margin + 8
    definition.table.headers.forEach((header, index) => {
      content += drawText(header, x, y - 3, 8, 'F2')
      x += widths[index] ?? 90
    })
    y -= 32

    definition.table.rows.forEach((row) => {
      ensureSpace(44)
      const descriptionLines = wrapText(row.columns[2] ?? '', 34).slice(0, 3)
      const rowHeight = Math.max(24, descriptionLines.length * 12 + 6)
      content += drawLine(margin, y + 6, pageWidth - margin, y + 6)
      x = margin + 8
      row.columns.forEach((column, index) => {
        if (index === 2) {
          descriptionLines.forEach((line, lineIndex) => {
            content += drawText(line, x, y - (lineIndex * 12), 8)
          })
        } else {
          content += drawText(column, x, y, 8)
        }
        x += widths[index] ?? 90
      })
      y -= rowHeight
    })
    y -= 8
  }

  if (definition.totals?.length) {
    ensureSpace(70)
    const boxWidth = 185
    const boxX = pageWidth - margin - boxWidth
    content += drawFillRect(boxX, y - (definition.totals.length * 18) - 12, boxWidth, definition.totals.length * 18 + 22)
    y -= 16
    definition.totals.forEach(([label, value]) => {
      content += drawText(label, boxX + 14, y, 9, 'F2')
      content += drawText(value, boxX + 105, y, 10, 'F2')
      y -= 18
    })
    y -= 12
  }

  if (definition.footer) {
    ensureSpace(45)
    content += drawLine(margin, margin + 26, pageWidth - margin, margin + 26)
    wrapText(definition.footer, 92).slice(0, 2).forEach((line, index) => {
      content += drawText(line, margin, margin + 10 - index * 11, 8)
    })
  }

  pages.push(content)
  return pages
}

export function buildFinancialPdfFile(definition: PdfDefinition, filename: string) {
  const invoicePages = buildInvoicePages(definition)
  if (invoicePages.length) return createPdfFile(invoicePages, filename)
  return createPdfFile(buildStandardPages(definition), filename)
}
