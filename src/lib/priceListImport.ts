export type PriceImportField = 'procedure_name' | 'icd10_code' | 'procedure_code' | 'price' | 'duration_minutes'

export type PriceImportRow = {
  rowNumber: number
  procedure_name: string
  icd10_code: string
  procedure_code: string
  price: string
  duration_minutes: string
  problems: string[]
}

const HEADER_ALIASES: Record<PriceImportField, string[]> = {
  procedure_name: ['procedure_name', 'procedure', 'service', 'service_name', 'name', 'description', 'item'],
  icd10_code: ['icd10_code', 'icd_10_code', 'icd10', 'icd_10', 'diagnosis_code'],
  procedure_code: ['procedure_code', 'code', 'tariff', 'tariff_code', 'billing_code'],
  price: ['price', 'amount', 'fee', 'rate', 'charge'],
  duration_minutes: ['duration_minutes', 'duration', 'minutes', 'mins', 'length'],
}

export const PRICE_IMPORT_TEMPLATE = [
  'procedure_name,icd10_code,procedure_code,price,duration_minutes',
  'Initial assessment,Z50.1,ASM001,850,60',
  'Follow-up session,Z50.1,THR002,650,45',
].join('\n')

function normaliseHeader(value: string) {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')
}

export function autoMatchHeaders(headers: string[]): Partial<Record<PriceImportField, number>> {
  const mapping: Partial<Record<PriceImportField, number>> = {}
  const used = new Set<number>()
  for (const field of Object.keys(HEADER_ALIASES) as PriceImportField[]) {
    const index = headers.findIndex((header, headerIndex) => {
      if (used.has(headerIndex)) return false
      return HEADER_ALIASES[field].includes(normaliseHeader(header))
    })
    if (index >= 0) {
      mapping[field] = index
      used.add(index)
    }
  }
  return mapping
}

export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let current = ''
  let row: string[] = []
  let quoted = false
  const source = text.replace(/^\uFEFF/, '')
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index]
    if (quoted) {
      if (char === '"' && source[index + 1] === '"') {
        current += '"'
        index += 1
      } else if (char === '"') {
        quoted = false
      } else {
        current += char
      }
      continue
    }
    if (char === '"') quoted = true
    else if (char === ',') {
      row.push(current)
      current = ''
    } else if (char === '\n') {
      row.push(current)
      rows.push(row)
      row = []
      current = ''
    } else if (char !== '\r') {
      current += char
    }
  }
  if (current || row.length) {
    row.push(current)
    rows.push(row)
  }
  return rows.filter((entry) => entry.some((cell) => cell.trim()))
}

export function previewPriceRows(
  table: string[][],
  mapping: Partial<Record<PriceImportField, number>>,
): PriceImportRow[] {
  return table.slice(1).map((cells, index) => {
    const read = (field: PriceImportField) => {
      const column = mapping[field]
      return column === undefined ? '' : (cells[column] ?? '').trim()
    }
    const procedure_name = read('procedure_name')
    const icd10_code = read('icd10_code')
    const procedure_code = read('procedure_code')
    const price = read('price').replace(/[R,\s]/g, '')
    const duration_minutes = read('duration_minutes')
    const problems: string[] = []
    if (!procedure_name) problems.push('Procedure name is required')
    if (!price || Number.isNaN(Number(price)) || Number(price) < 0) problems.push('Price must be zero or more')
    if (duration_minutes && (!/^\d+$/.test(duration_minutes) || Number(duration_minutes) <= 0)) {
      problems.push('Duration must be a whole number of minutes')
    }
    return {
      rowNumber: index + 2,
      procedure_name,
      icd10_code,
      procedure_code,
      price,
      duration_minutes,
      problems,
    }
  })
}

export function downloadPriceTemplate() {
  const blob = new Blob([PRICE_IMPORT_TEMPLATE], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = 'allidesk-price-list-template.csv'
  link.click()
  URL.revokeObjectURL(url)
}
