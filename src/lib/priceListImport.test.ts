import assert from 'node:assert/strict'
import test from 'node:test'
import { autoMatchHeaders, parseCsv, previewPriceRows } from './priceListImport.ts'

test('obvious spreadsheet headings are matched', () => {
  const mapping = autoMatchHeaders(['Service', 'ICD-10 code', 'Procedure code', 'Fee', 'Minutes'])
  assert.deepEqual(mapping, {
    procedure_name: 0,
    icd10_code: 1,
    procedure_code: 2,
    price: 3,
    duration_minutes: 4,
  })
})

test('bad price rows are flagged and good rows stay usable', () => {
  const table = parseCsv('procedure_name,procedure_code,price,duration_minutes\nAssessment,A1,850,60\n,B2,nope,0\n')
  const rows = previewPriceRows(table, autoMatchHeaders(table[0]))
  assert.equal(rows[0].problems.length, 0)
  assert.ok(rows[1].problems.length >= 2)
})
