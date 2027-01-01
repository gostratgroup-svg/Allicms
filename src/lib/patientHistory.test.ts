import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildInvoiceConfirmedHistoryTitle,
  buildPersonalTodoHistoryEvent,
  buildProcessNoteHistoryTitle,
  formatHistoryActorName,
  shouldWritePersonalTodoHistory,
} from './patientHistory.ts'

test('completed personal todos with a patient write a history entry', () => {
  const event = buildPersonalTodoHistoryEvent({
    tenantId: 'tenant-harbour',
    patientId: 'pat-ami',
    todoId: 'todo-1',
    title: 'Call Charl School',
    actorName: 'Lebo Mokoena',
    actorProfileId: 'user-owner',
    completedAt: '2027-01-01T13:40:00.000Z',
  })

  assert.ok(event)
  assert.equal(event?.event_title, 'Task completed: Call Charl School')
  assert.match(event?.event_body ?? '', /Completed by Lebo Mokoena/)
  assert.equal(event?.patient_id, 'pat-ami')
  assert.equal(event?.is_patient_visible, false)
  assert.equal(shouldWritePersonalTodoHistory({ patient_id: 'pat-ami', completed_at: '2027-01-01T13:40:00.000Z' }), true)
})

test('personal todos without a patient do not write history', () => {
  assert.equal(buildPersonalTodoHistoryEvent({
    tenantId: 'tenant-harbour',
    patientId: null,
    todoId: 'todo-2',
    title: 'Call father',
    actorName: 'Lebo Mokoena',
    actorProfileId: 'user-owner',
    completedAt: '2027-01-01T13:40:00.000Z',
  }), null)
  assert.equal(shouldWritePersonalTodoHistory({ patient_id: null, completed_at: '2027-01-01T13:40:00.000Z' }), false)
})

test('practice action history titles include the invoice number and actor', () => {
  assert.equal(formatHistoryActorName({ first_name: 'Lebo', last_name: 'Mokoena' }), 'Lebo Mokoena')
  assert.equal(buildInvoiceConfirmedHistoryTitle('INV-0012', 'Lebo Mokoena'), 'Invoice INV-0012 confirmed by Lebo Mokoena')
  assert.equal(buildProcessNoteHistoryTitle('Lebo Mokoena'), 'Process note completed by Lebo Mokoena')
})
