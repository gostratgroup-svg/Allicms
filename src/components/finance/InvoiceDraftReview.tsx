import { useEffect, useState } from 'react'
import { Button, ButtonLink, Card } from '../ui'
import {
  formatPaymentTermsLabel,
  formatRelationshipLabel,
  invoiceLineDescription,
  isSelfRelationship,
} from '../../lib/invoiceReview'

export type InvoiceReviewForm = {
  due_date: string
  payment_terms_days: string
  invoice_notes: string
  patient_full_name: string
  responsible_party_name: string
  relationship_to_patient: string
  billing_email: string
  billing_phone: string
  billing_address: string
  practice_name: string
  practice_email: string
  practice_phone: string
  therapist_name: string
  therapist_practice_number: string
  payment_instructions: string
}

export type InvoiceReviewLine = {
  id?: string
  procedure_name: string
  procedure_code?: string
  description: string
  icd10_code?: string
  quantity: string
  unit_price: string
  tax_rate: string
}

type InvoiceDraftReviewProps = {
  patientId: string
  currencyCode: string
  form: InvoiceReviewForm
  lines: InvoiceReviewLine[]
  lineTotals: Array<number | null>
  editable: boolean
  saving: boolean
  canManageFinance: boolean
  canVoid: boolean
  invoiceStatus: string
  confirmationBlocker: string
  canConfirm: boolean
  formatMoney: (value: number | null | undefined, currency?: string) => string
  onDueDateChange: (value: string) => void
  onNotesChange: (value: string) => void
  onSaveDetails: () => void
  onLineChange: (index: number, field: 'description' | 'quantity' | 'unit_price' | 'tax_rate' | 'procedure_name' | 'icd10_code' | 'procedure_code', value: string) => void
  onSaveLine: (index: number) => void
  onRemoveLine: (index: number) => void
  onAddLine: () => void
  onMarkReady: () => void
  onConfirm: () => void
  onVoid: () => void
}

function SummaryValue({ value }: { value: string }) {
  if (!value.trim()) return null
  return <span>{value}</span>
}

export function InvoiceDraftReview({
  patientId,
  currencyCode,
  form,
  lines,
  lineTotals,
  editable,
  saving,
  canManageFinance,
  canVoid,
  invoiceStatus,
  confirmationBlocker,
  canConfirm,
  formatMoney,
  onDueDateChange,
  onNotesChange,
  onSaveDetails,
  onLineChange,
  onSaveLine,
  onRemoveLine,
  onAddLine,
  onMarkReady,
  onConfirm,
  onVoid,
}: InvoiceDraftReviewProps) {
  const [notesOpen, setNotesOpen] = useState(Boolean(form.invoice_notes.trim()))
  const [editingLineIndex, setEditingLineIndex] = useState<number | null>(null)
  const billToName = form.responsible_party_name.trim() || form.patient_full_name.trim()
  const showRelationship = !isSelfRelationship(form.relationship_to_patient, billToName, form.patient_full_name)
  const showTherapist = Boolean(form.therapist_name.trim() || form.therapist_practice_number.trim())

  useEffect(() => {
    setNotesOpen(Boolean(form.invoice_notes.trim()))
  }, [form.invoice_notes])

  useEffect(() => {
    if (!lines.length) {
      setEditingLineIndex(null)
      return
    }
    const lastIndex = lines.length - 1
    if (!lines[lastIndex]?.id) setEditingLineIndex(lastIndex)
  }, [lines])

  return (
    <>
      <Card className="finance-panel invoice-review-panel">
        <div className="finance-panel-header">
          <div>
            <p>Invoice details</p>
            <h3>Bill to, from and terms</h3>
          </div>
        </div>

        <div className="invoice-review-parties">
          <article className="invoice-review-card">
            <h4>Bill to</h4>
            <strong>{billToName || 'Billing contact not set'}</strong>
            {showRelationship && form.relationship_to_patient.trim() && (
              <SummaryValue value={formatRelationshipLabel(form.relationship_to_patient)} />
            )}
            <SummaryValue value={form.billing_email} />
            <SummaryValue value={form.billing_phone} />
            <SummaryValue value={form.billing_address} />
            {patientId && (
              <ButtonLink variant="ghost" to={`/patients?patient=${patientId}&tab=details&details=responsible`}>
                Fix on patient file
              </ButtonLink>
            )}
          </article>

          <article className="invoice-review-card">
            <h4>From</h4>
            <strong>{form.practice_name.trim() || form.therapist_name.trim() || 'Practice details not set'}</strong>
            <SummaryValue value={form.practice_email} />
            <SummaryValue value={form.practice_phone} />
            {showTherapist && (
              <SummaryValue
                value={[form.therapist_name.trim(), form.therapist_practice_number.trim()].filter(Boolean).join(' · ')}
              />
            )}
            <ButtonLink variant="ghost" to="/practice/profile?section=billing">
              Change in Practice Setup
            </ButtonLink>
          </article>
        </div>

        <div className="invoice-review-terms">
          <label>
            <span>Due date</span>
            <input
              type="date"
              value={form.due_date}
              disabled={!editable}
              onChange={(event) => onDueDateChange(event.target.value)}
            />
          </label>
          <p>{formatPaymentTermsLabel(form.payment_terms_days)}</p>
        </div>

        {form.payment_instructions.trim() && (
          <div className="invoice-review-instructions">
            <span>Payment instructions</span>
            <p>{form.payment_instructions}</p>
          </div>
        )}

        <div className="invoice-review-notes">
          {notesOpen || form.invoice_notes.trim() ? (
            <label>
              <span>Invoice notes</span>
              <textarea
                rows={3}
                value={form.invoice_notes}
                disabled={!editable}
                onChange={(event) => onNotesChange(event.target.value)}
                placeholder="Optional note for this invoice"
              />
            </label>
          ) : editable ? (
            <button type="button" className="invoice-review-add-note" onClick={() => setNotesOpen(true)}>
              + Add a note
            </button>
          ) : null}
        </div>

        {editable && (
          <div className="finance-actions-row">
            <Button variant="secondary" onClick={onSaveDetails} disabled={saving}>Save draft details</Button>
            {invoiceStatus === 'review_required' && (
              <Button variant="secondary" onClick={onMarkReady} disabled={saving}>Mark Ready to Confirm</Button>
            )}
            <Button onClick={onConfirm} disabled={saving || !canConfirm}>Review and confirm</Button>
            {canManageFinance && (
              <Button variant="secondary" onClick={onVoid} disabled={saving || !canVoid}>Void Invoice</Button>
            )}
          </div>
        )}
        {editable && confirmationBlocker && invoiceStatus !== 'review_required' && (
          <div className="finance-warning-box">
            <strong>Before confirmation</strong>
            <span>{confirmationBlocker}</span>
          </div>
        )}
      </Card>

      <Card className="finance-panel invoice-review-panel">
        <div className="finance-panel-header">
          <div>
            <p>Line items</p>
            <h3>Services on this invoice</h3>
          </div>
          {editable && <Button variant="secondary" onClick={onAddLine} disabled={saving}>Add line</Button>}
        </div>

        {lines.length ? (
          <div className="invoice-review-lines">
            <div className="invoice-review-line-head" aria-hidden="true">
              <span>Description</span>
              <span>ICD-10 code</span>
              <span>Qty</span>
              <span>Unit price</span>
              <span>VAT</span>
              <span>Total</span>
            </div>
            {lines.map((line, index) => {
              const editing = editable && editingLineIndex === index
              return (
                <article key={line.id ?? `new-${index}`} className={`invoice-review-line${editing ? ' is-editing' : ''}`}>
                  <div className="invoice-review-line-main">
                    {editing ? (
                      <input
                        aria-label="Description"
                        value={line.description || line.procedure_name}
                        onChange={(event) => {
                          onLineChange(index, 'description', event.target.value)
                          onLineChange(index, 'procedure_name', event.target.value)
                        }}
                      />
                    ) : <strong>{invoiceLineDescription(line.description, line.procedure_name)}</strong>}
                    {editing ? (
                      <input
                        aria-label="ICD-10 codes"
                        value={line.icd10_code ?? ''}
                        placeholder="Z50.1"
                        onChange={(event) => onLineChange(index, 'icd10_code', event.target.value)}
                      />
                    ) : <span>{line.icd10_code || 'No ICD-10'}</span>}
                    <span>{formatMoney(lineTotals[index] ?? 0, currencyCode)}</span>
                  </div>
                  <div className="invoice-review-line-meta">
                    {editing ? (
                      <>
                        <label><span>Qty</span><input aria-label="Quantity" type="number" min="0.01" step="0.01" value={line.quantity} onChange={(event) => onLineChange(index, 'quantity', event.target.value)} /></label>
                        <label><span>Unit price</span><input aria-label="Unit price" type="number" min="0" step="0.01" value={line.unit_price} onChange={(event) => onLineChange(index, 'unit_price', event.target.value)} /></label>
                        <label><span>VAT</span><input aria-label="VAT" type="number" min="0" step="0.01" value={line.tax_rate} onChange={(event) => onLineChange(index, 'tax_rate', event.target.value)} /></label>
                      </>
                    ) : (
                      <span>Qty {line.quantity} · {formatMoney(Number(line.unit_price), currencyCode)} · VAT {line.tax_rate || 0}%</span>
                    )}
                  </div>
                  {editable && (
                    <div className="invoice-review-table-actions">
                      {editing ? (
                        <>
                          <Button variant="secondary" onClick={() => { onSaveLine(index); setEditingLineIndex(null) }} disabled={saving}>Save</Button>
                          <Button variant="ghost" onClick={() => onRemoveLine(index)} disabled={saving}>Remove</Button>
                        </>
                      ) : (
                        <Button variant="ghost" onClick={() => setEditingLineIndex(index)} disabled={saving}>Edit</Button>
                      )}
                    </div>
                  )}
                </article>
              )
            })}
          </div>
        ) : (
          <p className="quiet">Add at least one line item before confirming this invoice.</p>
        )}
      </Card>
    </>
  )
}
