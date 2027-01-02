import { useEffect, useId, useRef, useState } from 'react'
import { useOptionalAuth } from '../auth/AuthContext'
import { CloseButton } from '../components/CloseButton'
import { FileUploadField } from '../components/FileUploadField'
import { Button } from '../components/ui'
import { showErrorNotice, showSuccessNotice } from '../lib/appNotice'
import { onboardingClient } from '../lib/onboardingClient'
import { autoMatchHeaders, downloadPriceTemplate, parseCsv, previewPriceRows, type PriceImportField, type PriceImportRow } from '../lib/priceListImport'
import readXlsxFile from 'read-excel-file/browser'

type PriceListImportPanelProps = {
  onImported?: () => void
  defaultListName?: string
  saveRows?: (listName: string, rows: PriceImportRow[]) => Promise<void>
}

export function PriceListImportPanel({ onImported, defaultListName = 'Imported rates', saveRows }: PriceListImportPanelProps) {
  const activeTenant = useOptionalAuth()?.activeTenant ?? null
  const titleId = useId()
  const dialogRef = useRef<HTMLDivElement>(null)
  const openButtonRef = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const [headers, setHeaders] = useState<string[]>([])
  const [table, setTable] = useState<string[][]>([])
  const [mapping, setMapping] = useState<Partial<Record<PriceImportField, number>>>({})
  const [rows, setRows] = useState<PriceImportRow[]>([])
  const [listName, setListName] = useState(defaultListName)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const close = () => {
    setOpen(false)
    setError('')
    window.setTimeout(() => openButtonRef.current?.focus(), 0)
  }

  useEffect(() => {
    if (!open) return
    const dialog = dialogRef.current
    const focusable = () => Array.from(dialog?.querySelectorAll<HTMLElement>('button, input, select, textarea, [href], [tabindex]:not([tabindex="-1"])') ?? [])
      .filter((element) => !element.hasAttribute('disabled'))
    focusable()[0]?.focus()

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        close()
        return
      }
      if (event.key !== 'Tab') return
      const items = focusable()
      if (!items.length) return
      const first = items[0]
      const last = items[items.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [open])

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
    setError('')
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
    setError('Upload an Excel or CSV file only.')
  }

  const save = async () => {
    const goodRows = rows.filter((row) => row.problems.length === 0)
    if (!goodRows.length) {
      setError('No valid rows to save.')
      return
    }
    setSaving(true)
    setError('')
    try {
      if (saveRows) {
        await saveRows(listName.trim() || defaultListName, goodRows)
      } else {
        const client = onboardingClient()
        if (!client || !activeTenant?.id) return
        const created = await client.from('price_lists').insert({
          tenant_id: activeTenant.id,
          name: listName.trim() || 'Imported rates',
          is_active: true,
          is_default: false,
        }).select('id').single()
        if (created.error || !created.data) throw new Error(created.error?.message || 'The price list could not be created.')
        const inserted = await client.from('price_list_items').insert(goodRows.map((row) => ({
          tenant_id: activeTenant.id,
          price_list_id: created.data.id,
          procedure_name: row.procedure_name,
          procedure_code: row.procedure_code || null,
          icd10_code: row.icd10_code || null,
          price: Number(row.price),
          duration_minutes: row.duration_minutes ? Number(row.duration_minutes) : null,
          metadata: row.icd10_code ? { icd10_code: row.icd10_code } : {},
          is_active: true,
        })))
        if (inserted.error) throw new Error(inserted.error.message)
      }
      showSuccessNotice(`${goodRows.length} services imported.`)
      setHeaders([])
      setTable([])
      setRows([])
      close()
      onImported?.()
    } catch (saveError) {
      const message = saveError instanceof Error ? saveError.message : 'The services could not be imported.'
      setError(message)
      showErrorNotice(message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <div className="price-import-bar">
        <button ref={openButtonRef} type="button" className="ui-button ui-button-secondary" onClick={() => setOpen(true)}>Import Excel or CSV</button>
        <button type="button" className="ui-button ui-button-secondary" onClick={downloadPriceTemplate}>Download template</button>
      </div>
      {open && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.currentTarget === event.target) close() }}>
          <div ref={dialogRef} className="modal-window price-import-modal" role="dialog" aria-modal="true" aria-labelledby={titleId}>
            <header className="modal-header">
              <h3 id={titleId}>Import Excel or CSV</h3>
              <CloseButton label="Close price list import" onClick={close} />
            </header>
            <div className="price-import-modal-body">
              <p>Choose a file, check any flagged rows, then save the valid services.</p>
              <label><span>Price list name</span><input value={listName} onChange={(event) => setListName(event.target.value)} /></label>
              <FileUploadField label="File" accept=".csv,.xlsx,.xls,text/csv" onFile={(file) => void onFile(file)} />
              {headers.length > 0 && (['procedure_name', 'icd10_code', 'procedure_code', 'price', 'duration_minutes'] as PriceImportField[]).map((field) => (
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
                <ul className="price-import-review">
                  {rows.map((row) => (
                    <li key={row.rowNumber} className={row.problems.length ? 'bad' : ''}>
                      {row.procedure_name || 'Unnamed'} · {row.problems.join(', ') || 'Ready'}
                    </li>
                  ))}
                </ul>
              )}
              {error && <p className="onboarding-error">{error}</p>}
            </div>
            <footer className="modal-footer">
              <Button variant="secondary" onClick={close}>Cancel</Button>
              <Button disabled={saving || rows.every((row) => row.problems.length > 0)} onClick={() => void save()}>{saving ? 'Saving…' : 'Save imported prices'}</Button>
            </footer>
          </div>
        </div>
      )}
    </>
  )
}
