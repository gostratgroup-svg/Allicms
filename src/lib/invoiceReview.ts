export function isSelfRelationship(
  relationship: string | null | undefined,
  responsibleName: string | null | undefined,
  patientName: string | null | undefined,
) {
  const normalisedRelationship = (relationship ?? '').trim().toLowerCase().replaceAll('_', ' ')
  if (!normalisedRelationship) {
    const responsible = (responsibleName ?? '').trim().toLowerCase()
    const patient = (patientName ?? '').trim().toLowerCase()
    return !responsible || !patient || responsible === patient
  }
  if (['self', 'the patient', 'patient', 'same', 'same as patient'].includes(normalisedRelationship)) return true
  const responsible = (responsibleName ?? '').trim().toLowerCase()
  const patient = (patientName ?? '').trim().toLowerCase()
  return Boolean(responsible && patient && responsible === patient)
}

export function formatRelationshipLabel(relationship: string) {
  return relationship.trim().replaceAll('_', ' ')
}

export function formatPaymentTermsLabel(days: string | number | null | undefined) {
  const value = Math.max(0, Math.round(Number(days) || 0))
  return value === 1 ? 'Payment terms: 1 day' : `Payment terms: ${value} days`
}

export function invoiceLineDescription(description: string, procedureName: string) {
  return description.trim() || procedureName.trim() || 'Invoice item'
}
