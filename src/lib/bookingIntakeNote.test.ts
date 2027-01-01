import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildBookingIntakeNoteInsert,
  findBookingIntakeNote,
  isBookingIntakeNote,
  shouldInsertBookingIntakeNote,
} from './bookingIntakeNote.ts'

const baseNote = {
  id: 'note-1',
  patient_id: 'pat-ami',
  event_type: 'internal_patient_note',
  event_body: 'Assessment for speech delay.',
  source_table: 'patients',
  source_id: 'pat-ami',
  is_patient_visible: false,
  metadata: { note_kind: 'initial_patient_note', visibility: 'internal' },
  deleted_at: null,
  updated_at: '2027-01-01T10:00:00.000Z',
}

test('booking intake notes match the patient profile internal note', () => {
  assert.equal(isBookingIntakeNote(baseNote), true)
  assert.equal(isBookingIntakeNote({ ...baseNote, is_patient_visible: true }), false)
  assert.equal(isBookingIntakeNote({ ...baseNote, event_type: 'patient_created' }), false)
  assert.equal(isBookingIntakeNote({ ...baseNote, deleted_at: '2027-01-01T11:00:00.000Z' }), false)
})

test('the latest matching intake note is selected for a patient', () => {
  const older = { ...baseNote, id: 'note-old', updated_at: '2026-12-01T10:00:00.000Z', event_body: 'Older note' }
  const otherPatient = { ...baseNote, id: 'note-other', patient_id: 'pat-ben' }
  assert.equal(findBookingIntakeNote([older, otherPatient, baseNote], 'pat-ami')?.id, 'note-1')
  assert.equal(findBookingIntakeNote([older, otherPatient], 'pat-missing'), null)
})

test('an existing intake note is never overwritten from booking', () => {
  assert.equal(shouldInsertBookingIntakeNote(null, 'Reason for visit'), true)
  assert.equal(shouldInsertBookingIntakeNote(null, '   '), false)
  assert.equal(shouldInsertBookingIntakeNote({ id: 'note-1' }, 'Replacement note'), false)
})

test('booking intake note inserts stay internal and attached to the patient', () => {
  const insert = buildBookingIntakeNoteInsert({
    tenantId: 'tenant-harbour',
    patientId: 'pat-ami',
    noteText: '  Referral from school.  ',
    createdByProfileId: 'user-lebo',
  })

  assert.equal(insert.event_body, 'Referral from school.')
  assert.equal(insert.event_type, 'internal_patient_note')
  assert.equal(insert.is_patient_visible, false)
  assert.equal(insert.source_table, 'patients')
  assert.equal(insert.source_id, 'pat-ami')
  assert.deepEqual(insert.metadata, {
    source: 'booking_panel',
    note_kind: 'initial_patient_note',
    visibility: 'internal',
  })
})
