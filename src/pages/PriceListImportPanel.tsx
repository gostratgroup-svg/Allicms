import { useState } from 'react'
import { useAuth } from '../auth/AuthContext'
import { Button, Card } from '../components/ui'
import { showErrorNotice, showSuccessNotice } from '../lib/appNotice'
import { onboardingClient } from '../lib/onboardingClient'
import { autoMatchHeaders, downloadPriceTemplate, parseCsv, previewPriceRows, type PriceImportField, type PriceImportRow } from '../lib/priceListImport'
import readXlsxFile from 'read-excel-file/browser'

export function PriceListImportPanel({ onImported }: { onImported?: () => void }) {
  const { activeTenant } = useAuth()
  const [headers, setHeaders] = useState<string[]>([])
  const [table, setTable] = useState<string[][]>([])
  const [mapping, setMapping] = useState<Partial<Record<PriceImportField, number>>>({})
  const [rows, setRows] = useState<PriceImportRow[]>([])
  const [listName, setListName] = useState('Imported rates')
  const [saving, setSaving] = useState(false)

  const applyTable = (nextTable: string[][]) => {
    const nextHeaders = nextTable[0] ?? []
    const nextMapping = autoMatchHeaders(nextHeaders)
    setHeaders(nextHeaders)
    setTable(nextTable)
    setMapping(nextMapping)
    setRows(previewPriceRows(nextTable, nextMapping))
  }

  const onFile = async (file: File | null) => {
    if (!file) return
    const lower = file.name.toLowerCase()
    if (lower.endsWith('.csv')) {
      applyTable(parseCsv(await file.text()))
      return
    }
    if (lower.endsWith('.xlsx') || lower.endsWith('.xls')) {
      const sheets = await readXlsxFile(file)
      const sheet = sheets[0]?.data ?? []
      applyTable(sheet.map((row) => row.map((cell) => (cell == null ? '' : String(cell)))))
      return
    }
    showErrorNotice('Upload an Excel or CSV file only.')
  }

  const save = async () => {
    const client = onboardingClient()
    if (!client || !activeTenant?.id) return
    const goodRows = rows.filter((row) => row.problems.length === 0)
    if (!goodRows.length) {
      showErrorNotice('No valid rows to save.')
      return
    }
    setSaving(true)
    const created = await client.from('price_lists').insert({
      tenant_id: activeTenant.id,
      name: listName.trim() || 'Imported rates',
      is_active: true,
      is_default: false,
    }).select('id').single()
    if (created.error || !created.data) {
      setSaving(false)
      showErrorNotice(created.error?.message || 'The price list could not be created.')
      return
    }
    const inserted = await client.from('price_list_items').insert(goodRows.map((row) => ({
      tenant_id: activeTenant.id,
      price_list_id: created.data.id,
      procedure_name: row.procedure_name,
      procedure_code: row.procedure_code || null,
      price: Number(row.price),
      duration_minutes: row.duration_minutes ? Number(row.duration_minutes) : null,
      is_active: true,
    })))
    setSaving(false)
    if (inserted.error) {
      showErrorNotice(inserted.error.message)
      return
    }
    showSuccessNotice(`${goodRows.length} services imported.`)
    onImported?.()
  }

  return (
    <Card>
      <h3>Import Excel or CSV</h3>
      <p>Download the template, match the columns, check flagged rows, then save. Images and documents are not imported.</p>
      <Button variant="secondary" onClick={downloadPriceTemplate}>Download template</Button>
      <label><span>Price list name</span><input value={listName} onChange={(event) => setListName(event.target.value)} /></label>
      <label><span>File</span><input type="file" accept=".csv,.xlsx,.xls,text/csv" onChange={(event) => void onFile(event.target.files?.[0] ?? null)} /></label>
      {headers.length > 0 && (['procedure_name', 'procedure_code', 'price', 'duration_minutes'] as PriceImportField[]).map((field) => (
        <label key={field}>
          <span>{field.replaceAll('_', ' ')}</span>
          <select
            value={mapping[field] ?? ''}
            onChange={(event) => {
              const next = { ...mapping, [field]: event.target.value === '' ? undefined : Number(event.target.value) }
              setMapping(next)
              setRows(previewPriceRows(table, next))
            }}
          >
            <option value="">Not mapped</option>
            {headers.map((header, index) => <option key={`${header}-${index}`} value={index}>{header || `Column ${index + 1}`}</option>)}
          </select>
        </label>
      ))}
      {rows.length > 0 && (
        <ul>
          {rows.slice(0, 12).map((row) => (
            <li key={row.rowNumber}>{row.procedure_name || 'Unnamed'} · {row.problems.join(', ') || 'Ready'}</li>
          ))}
        </ul>
      )}
      <Button disabled={saving || rows.every((row) => row.problems.length > 0)} onClick={() => void save()}>{saving ? 'Saving…' : 'Save imported prices'}</Button>
    </Card>
  )
}
