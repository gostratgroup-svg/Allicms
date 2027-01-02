import type { Json } from './database.types.ts'
import { formatIcd10Codes, parseIcd10Codes } from './icd10.ts'

function jsonObject(value: Json | null | undefined): { [key: string]: Json | undefined } {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
}

export function icd10CodeFromMetadata(metadata: Json | null | undefined) {
  const value = jsonObject(metadata).icd10_code
  return typeof value === 'string' ? value : ''
}

export function serviceDefaultIcd10(item: { icd10_code?: string | null; metadata?: Json | null } | null | undefined) {
  const fromColumn = item?.icd10_code?.trim() ?? ''
  if (fromColumn) return fromColumn
  return icd10CodeFromMetadata(item?.metadata)
}

export function metadataWithIcd10Code(metadata: Json | null | undefined, value: string): Json {
  const nextMetadata = { ...jsonObject(metadata) }
  const icd10Code = formatIcd10Codes(parseIcd10Codes(value))
  if (icd10Code) nextMetadata.icd10_code = icd10Code
  else delete nextMetadata.icd10_code
  return nextMetadata
}

export function normalizeServiceIcd10(value: string) {
  return formatIcd10Codes(parseIcd10Codes(value))
}

export function prefillWrapUpIcd10(lineIcd10: string | null | undefined, serviceDefault: string | null | undefined) {
  const existing = (lineIcd10 ?? '').trim()
  if (existing) return existing
  return (serviceDefault ?? '').trim()
}
