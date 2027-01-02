import assert from 'node:assert/strict'
import test from 'node:test'
import {
  SUPPORT_TICKET_STATUSES,
  SUPPORT_TICKET_TOPICS,
  SUPPORT_TICKET_URGENCIES,
  supportTicketFirstLine,
  supportTicketStatusLabel,
  supportTicketTopicLabel,
  supportTicketUrgencyLabel,
  validateSupportTicketDraft,
  validateSupportTicketScreenshot,
} from './supportTicketOptions.ts'

test('ticket form choices stay short and staff-facing', () => {
  assert.deepEqual(
    SUPPORT_TICKET_TOPICS.map((item) => item.label),
    [
      'Bookings and calendar',
      'Patients',
      'Sessions and notes',
      'Invoices and payments',
      'Patient Link',
      'Practice setup',
      'Login and access',
      'Something else',
    ],
  )
  assert.equal(SUPPORT_TICKET_URGENCIES.length, 3)
  assert.deepEqual(SUPPORT_TICKET_STATUSES.map((item) => item.label), ['Open', 'In progress', 'Resolved'])
})

test('ticket labels stay readable for staff and Super Admin', () => {
  assert.equal(supportTicketTopicLabel('bookings_calendar'), 'Bookings and calendar')
  assert.equal(supportTicketUrgencyLabel('blocking'), 'Blocking my work')
  assert.equal(supportTicketStatusLabel('in_progress'), 'In progress')
  assert.equal(supportTicketFirstLine('Calendar is blank.\nPlease help.'), 'Calendar is blank. Please help.')
})

test('ticket draft validation asks for topic, urgency and a description', () => {
  assert.equal(validateSupportTicketDraft({ topic: '', urgency: 'soon', description: 'Calendar is blank' }), 'Choose what this is about.')
  assert.equal(validateSupportTicketDraft({ topic: 'patients', urgency: '', description: 'Need help' }), 'Choose how urgent this is.')
  assert.equal(validateSupportTicketDraft({ topic: 'patients', urgency: 'soon', description: '   ' }), 'Add a short description so we know how to help.')
  assert.equal(validateSupportTicketDraft({ topic: 'patients', urgency: 'soon', description: 'Need help finding a file.' }), '')
})

test('optional screenshots must be a small image', () => {
  const png = new File(['abc'], 'screen.png', { type: 'image/png' })
  const pdf = new File(['abc'], 'notes.pdf', { type: 'application/pdf' })
  assert.equal(validateSupportTicketScreenshot(null), '')
  assert.equal(validateSupportTicketScreenshot(png), '')
  assert.equal(validateSupportTicketScreenshot(pdf), 'Use a JPG, PNG or WebP screenshot.')
})
