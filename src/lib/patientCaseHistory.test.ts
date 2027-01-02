import assert from 'node:assert/strict'
import test from 'node:test'
import {
  formatHistoryPlace,
  formatHistoryTimeRange,
  isCommunicationHistoryEvent,
  isSessionCompletedHistoryEvent,
  readHistoryBookingId,
  summariseDeliveryStatus,
} from './patientCaseHistory.ts'

test('session completed history uses the booking reference from metadata', () => {
  assert.equal(isSessionCompletedHistoryEvent({ event_type: 'session_completed', event_title: 'Session completed' }), true)
  assert.equal(readHistoryBookingId({
    event_type: 'session_completed',
    source_table: 'sessions',
    source_id: 'ses-1',
    metadata: { booking_id: 'book-1' },
  }), 'book-1')
})

test('communication history is recognised from the PR 25 event type', () => {
  assert.equal(isCommunicationHistoryEvent({
    event_type: 'feedback_communication_sent',
    source_table: 'patient_feedback_communications',
  }), true)
})

test('history session cards format time, place and delivery status', () => {
  assert.match(formatHistoryTimeRange('2027-01-01T10:00:00+02:00', '2027-01-01T11:00:00+02:00'), /2027/)
  assert.match(formatHistoryTimeRange('2027-01-01T10:00:00+02:00', '2027-01-01T11:00:00+02:00'), /10:00 – 11:00/)
  assert.doesNotMatch(formatHistoryTimeRange('2027-01-01T14:30:00+02:00', '2027-01-01T15:15:00+02:00'), /am|pm/i)
  assert.equal(formatHistoryPlace({ appointmentMode: 'online' }), 'Online')
  assert.equal(formatHistoryPlace({ appointmentMode: 'in_person', roomLabel: 'Room 2' }), 'Room 2')
  assert.equal(summariseDeliveryStatus(['accepted', 'accepted']), 'Email sent')
  assert.equal(summariseDeliveryStatus(['accepted', 'failed']), 'Email failed')
})
