import { useMemo, useState } from 'react'
import { AccessibleModal } from '../components/AccessibleModal'
import { FileUploadField } from '../components/FileUploadField'
import { Button } from '../components/ui'
import { showErrorNotice, showSuccessNotice, showWarningNotice } from '../lib/appNotice'
import { isSupabaseConfigured, supabase } from '../lib/supabase'
import type { Json } from '../lib/database.types'
import {
  PATIENT_IMPORT_FIELDS,
  PATIENT_IMPORT_FIELD_LABELS,
  autoMatchPatientHeaders,
  displayPatientImportName,
  downloadPatientImportTemplate,
  importablePatientRows,
  parseCsv,
  patientImportPayload,
  previewPatientImportRows,
  refreshPatientImportRow,
  spreadsheetCellText,
  type ExistingPatientMatch,
  type PatientImportField,
  type PatientImportResult,
  type PatientImportRow,
} from '../lib/patientImport'
import readXlsxFile from 'read-excel-file/browser'

type PatientImportPanelProps = {
  tenantId?: string | null
  existingPatients: ExistingPatientMatch[]
  canImport: boolean
  preview?: boolean
  previewOpen?: boolean
  previewRows?: PatientImportRow[]
  previewResult?: PatientImportResult | null
  onImported?: () => void
}

function parseResult(value: Json | null): PatientImportResult | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const payload = value as { ok?: boolean; created?: PatientImportResult['created']; skipped?: PatientImportResult['skipped']; failed?: PatientImportResult['failed'] }
  if (!payload.ok) return null
  return {
    created: payload.created ?? [],
    skipped: payload.skipped ?? [],
    failed: payload.failed ?? [],
  }
}

export function PatientImportPanel({
  tenantId,
  existingPatients,
  canImport,
  preview = false,
  previewOpen = false,
  previewRows,
  previewResult = null,
  onImported,
}: PatientImportPanelProps) {
  const [open, setOpen] = useState(previewOpen)
  const [headers, setHeaders] = useState<string[]>(previewRows ? ['Preview'] : [])
  const [table, setTable] = useState<string[][]>([])
  const [mapping, setMapping] = useState<Partial<Record<PatientImportField, number>>>({})
  const [rows, setRows] = useState<PatientImportRow[]>(previewRows ?? [])
  const [editingRow, setEditingRow] = useState<number | null>(previewRows?.[1]?.rowNumber ?? null)
  const [saving, setSaving] = useState(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState<PatientImportResult | null>(previewResult)
  const [inviteSummary, setInviteSummary] = useState('')

  const readyCount = useMemo(() => importablePatientRows(rows).length, [rows])
  const problemCount = rows.filter((row) => row.problems.length > 0).length
  const duplicateCount = rows.filter((row) => row.duplicateReasons.length > 0).length

  if (!canImport) return null

  const close = () => {
    if (saving || sending) return
    setOpen(false)
    setError('')
  }

  const applyTable = (nextTable: string[][]) => {
    const nextHeaders = nextTable[0] ?? []
    const nextMapping = autoMatchPatientHeaders(nextHeaders)
    setHeaders(nextHeaders)
    setTable(nextTable)
    setMapping(nextMapping)
    setRows(previewPatientImportRows(nextTable, nextMapping, existingPatients))
    setEditingRow(null)
    setResult(null)
    setInviteSummary('')
  }

  const onFile = async (file: File | null) => {
    if (!file) return
    setError('')
    const lower = file.name.toLowerCase()
    try {
      if (lower.endsWith('.csv')) {
        applyTable(parseCsv(await file.text()))
        return
      }
      if (lower.endsWith('.xlsx') || lower.endsWith('.xls')) {
        const sheets = await readXlsxFile(file)
        const sheet = sheets[0]?.data ?? []
        applyTable(sheet.map((row) => row.map((cell) => spreadsheetCellText(cell))))
        return
      }
      setError('Upload an Excel or CSV file only.')
    } catch {
      setError('That file could not be read. Download the template and try again.')
    }
  }

  const updateMapping = (field: PatientImportField, column: number | undefined) => {
    const next = { ...mapping, [field]: column }
    setMapping(next)
    setRows(previewPatientImportRows(table, next, existingPatients))
  }

  const updateRow = (rowNumber: number, patch: Partial<PatientImportRow>) => {
    setRows((current) => {
      const next = current.map((row) => row.rowNumber === rowNumber ? { ...row, ...patch } : row)
      return next.map((row) => refreshPatientImportRow(row, existingPatients, next))
    })
  }

  const save = async () => {
    const payloadRows = rows
    if (!importablePatientRows(payloadRows).length) {
      setError('Fix or skip the flagged rows before importing.')
      return
    }
    setSaving(true)
    setError('')
    try {
      if (preview) {
        const created = importablePatientRows(payloadRows).map((row, index) => ({
          rowNumber: row.rowNumber,
          patientId: `preview-${index + 1}`,
          patientNumber: `HK-${String(index + 20).padStart(4, '0')}`,
          name: displayPatientImportName(row),
        }))
        setResult({
          created,
          skipped: payloadRows.filter((row) => row.skip).map((row) => ({
            rowNumber: row.rowNumber,
            name: displayPatientImportName(row),
            reason: row.duplicateReasons[0] || row.problems[0] || 'Skipped',
          })),
          failed: [],
        })
        showSuccessNotice(`${created.length} patients imported.`)
        return
      }
      if (!supabase || !tenantId || !isSupabaseConfigured) {
        throw new Error('Patient import is unavailable.')
      }
      const imported = await supabase.rpc('import_practice_patients', {
        target_tenant_id: tenantId,
        patients_input: patientImportPayload(payloadRows) as unknown as Json,
      })
      const parsed = parseResult(imported.data)
      if (imported.error || !parsed) {
        throw new Error('The patients could not be imported. Apply the import database update, then try again.')
      }
      setResult(parsed)
      showSuccessNotice(`${parsed.created.length} patients imported.`)
      showWarningNotice('Imported patients still need to confirm their details and sign consent on Patient Link.')
      onImported?.()
    } catch (saveError) {
      const message = saveError instanceof Error ? saveError.message : 'The patients could not be imported.'
      setError(message)
      showErrorNotice(message)
    } finally {
      setSaving(false)
    }
  }

  const sendInvites = async () => {
    if (!result?.created.length) return
    setSending(true)
    setInviteSummary('')
    try {
      if (preview) {
        setInviteSummary(`Patient Link emails queued for ${result.created.length} imported patients.`)
        showSuccessNotice('Patient Link emails sent.')
        return
      }
      if (!supabase) throw new Error('Patient Link is unavailable.')
      let emailed = 0
      let missingEmail = 0
      let failed = 0
      for (const item of result.created) {
        if (!item.patientId) {
          failed += 1
          continue
        }
        const sent = await supabase.rpc('staff_resend_patient_link', { target_patient_id: item.patientId })
        const payload = sent.data && typeof sent.data === 'object' && !Array.isArray(sent.data)
          ? sent.data as { ok?: boolean; emailed?: boolean }
          : null
        if (sent.error || !payload?.ok) failed += 1
        else if (payload.emailed) emailed += 1
        else missingEmail += 1
      }
      const summary = `${emailed} Patient Link emails sent. ${missingEmail} had no email address. ${failed} could not be sent.`
      setInviteSummary(summary)
      if (failed) showWarningNotice(summary)
      else showSuccessNotice(summary)
    } catch (sendError) {
      const message = sendError instanceof Error ? sendError.message : 'The Patient Link emails could not be sent.'
      setError(message)
      showErrorNotice(message)
    } finally {
      setSending(false)
    }
  }

  return (
    <>
      <div className="patients-import-actions">
        <span className="patients-import-actions-spacer" aria-hidden="true">Import</span>
        <Button variant="secondary" onClick={() => setOpen(true)}>Import patients</Button>
      </div>
      {open && (
        <AccessibleModal title="Import patients" eyebrow="Patients" onClose={close} className="patient-import-modal" closeDisabled={saving || sending} closeLabel="Close patient import">
          <div className="patient-import-body">
            <p>Add existing patients from a spreadsheet. They will confirm these details and still sign POPIA and privacy consent on Patient Link.</p>
            {!result && (
              <>
                <div className="patient-import-file-row">
                  <Button variant="secondary" onClick={downloadPatientImportTemplate}>Download template</Button>
                  <FileUploadField
                    className="patient-import-file"
                    label="Spreadsheet"
                    accept=".csv,.xlsx,.xls,text/csv"
                    onFile={(file) => void onFile(file)}
                  />
                </div>
                {headers.length > 0 && headers[0] !== 'Preview' && (
                  <details className="patient-import-mapping">
                    <summary>Match spreadsheet columns</summary>
                    <div className="patient-import-mapping-grid">
                      {PATIENT_IMPORT_FIELDS.map((field) => (
                        <label key={field}>
                          <span>{PATIENT_IMPORT_FIELD_LABELS[field]}</span>
                          <select
                            value={mapping[field] ?? ''}
                            onChange={(event) => updateMapping(field, event.target.value === '' ? undefined : Number(event.target.value))}
                          >
                            <option value="">Not mapped</option>
                            {headers.map((header, index) => <option key={`${header}-${index}`} value={index}>{header || `Column ${index + 1}`}</option>)}
                          </select>
                        </label>
                      ))}
                    </div>
                  </details>
                )}
                {rows.length > 0 && (
                  <>
                    <p className="patient-import-counts">
                      {readyCount} ready · {problemCount} with {problemCount === 1 ? 'error' : 'errors'} · {duplicateCount} likely {duplicateCount === 1 ? 'duplicate' : 'duplicates'}
                    </p>
                    <div className="patient-import-review">
                      {rows.map((row) => (
                        <article key={row.rowNumber} className={`patient-import-row${row.problems.length ? ' is-error' : ''}${row.duplicateReasons.length ? ' is-duplicate' : ''}`}>
                          <header>
                            <div>
                              <strong>{displayPatientImportName(row)}</strong>
                              <span>Row {row.rowNumber}</span>
                            </div>
                            <label className="patient-import-skip">
                              <input
                                type="checkbox"
                                checked={row.skip}
                                disabled={row.problems.length > 0 || row.duplicateReasons.length > 0}
                                onChange={(event) => updateRow(row.rowNumber, { manualSkip: event.target.checked })}
                              />
                              Skip
                            </label>
                          </header>
                          {row.problems.map((problem) => <p key={problem} className="patient-import-flag is-error">{problem}</p>)}
                          {row.duplicateReasons.map((reason) => <p key={reason} className="patient-import-flag is-duplicate">{reason}</p>)}
                          {!row.problems.length && !row.duplicateReasons.length && <p className="patient-import-flag is-ready">Ready to import</p>}
                          <button type="button" className="ui-button ui-button-ghost" onClick={() => setEditingRow(editingRow === row.rowNumber ? null : row.rowNumber)}>
                            {editingRow === row.rowNumber ? 'Hide details' : 'Fix details'}
                          </button>
                          {editingRow === row.rowNumber && (
                            <div className="patient-import-edit-grid">
                              {(['first_name', 'last_name', 'date_of_birth', 'id_number', 'email', 'phone', 'address_line_1', 'city', 'province', 'medical_aid_name', 'medical_aid_number', 'responsible_full_name', 'emergency_full_name', 'emergency_phone'] as PatientImportField[]).map((field) => (
                                <label key={field}>
                                  <span>{PATIENT_IMPORT_FIELD_LABELS[field]}</span>
                                  <input
                                    value={row[field]}
                                    onChange={(event) => updateRow(row.rowNumber, { [field]: event.target.value })}
                                  />
                                </label>
                              ))}
                            </div>
                          )}
                        </article>
                      ))}
                    </div>
                  </>
                )}
              </>
            )}
            {result && (
              <div className="patient-import-result">
                <h3>Import finished</h3>
                <ul>
                  <li><strong>{result.created.length}</strong> created</li>
                  <li><strong>{result.skipped.length}</strong> skipped</li>
                  <li><strong>{result.failed.length}</strong> failed</li>
                </ul>
                {result.created.length > 0 && (
                  <p>Created: {result.created.map((item) => `${item.name}${item.patientNumber ? ` (${item.patientNumber})` : ''}`).join(', ')}</p>
                )}
                {result.skipped.length > 0 && (
                  <p>Skipped: {result.skipped.map((item) => `${item.name} · ${item.reason ?? 'Skipped'}`).join('; ')}</p>
                )}
                {result.failed.length > 0 && (
                  <p>Failed: {result.failed.map((item) => `${item.name} · ${item.reason ?? 'Could not save'}`).join('; ')}</p>
                )}
                <p>You can send Patient Link now, or later from each Patient File. Nothing is emailed until you choose Send Patient Link emails.</p>
                {inviteSummary && <p>{inviteSummary}</p>}
              </div>
            )}
            {error && <p className="onboarding-error">{error}</p>}
          </div>
          <footer className="modal-footer patient-import-footer">
            <Button variant="secondary" onClick={close} disabled={saving || sending}>{result ? 'Close' : 'Cancel'}</Button>
            {!result && <Button disabled={saving || readyCount === 0} onClick={() => void save()}>{saving ? 'Importing…' : `Import ${readyCount} ${readyCount === 1 ? 'patient' : 'patients'}`}</Button>}
            {result && result.created.length > 0 && (
              <Button disabled={sending} onClick={() => void sendInvites()}>{sending ? 'Sending…' : 'Send Patient Link emails'}</Button>
            )}
          </footer>
        </AccessibleModal>
      )}
    </>
  )
}
