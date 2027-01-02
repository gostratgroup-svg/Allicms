const ICD10_CODE_PATTERN = /^[A-Z][0-9]{2}(?:\.[0-9A-Z]{1,4})?$/

export function normalizeIcd10Code(value: string) {
  return value.trim().toUpperCase().replace(/\s+/g, '')
}

export function isValidIcd10Code(value: string) {
  return ICD10_CODE_PATTERN.test(normalizeIcd10Code(value))
}

export function parseIcd10Codes(value: string | null | undefined) {
  if (!value) return []
  const seen = new Set<string>()
  const codes: string[] = []
  for (const part of value.split(/[,;/|]+/)) {
    const code = normalizeIcd10Code(part)
    if (!code || seen.has(code)) continue
    seen.add(code)
    codes.push(code)
  }
  return codes
}

export function formatIcd10Codes(codes: string[]) {
  return parseIcd10Codes(codes.join(', ')).join(', ')
}

export function validateIcd10Codes(value: string | null | undefined) {
  const codes = parseIcd10Codes(value)
  if (!codes.length) return ''
  const invalid = codes.find((code) => !isValidIcd10Code(code))
  if (!invalid) return ''
  return `${invalid} is not a valid ICD-10 code. Use a letter, two digits, and an optional dot with an extension, such as Z50.1.`
}

export function formatInvoiceLineCode(icd10Code: string | null | undefined, tariffCode: string | null | undefined) {
  const codes = parseIcd10Codes(icd10Code)
  const tariff = (tariffCode ?? '').trim()
  if (codes.length && tariff) return `${codes.join(', ')} (${tariff})`
  if (codes.length) return codes.join(', ')
  return tariff
}
