import assert from 'node:assert/strict'
import test from 'node:test'
import {
  resolvePatientFileLocation,
  resolveVisiblePatientFileLocation,
} from './patientCaseManagement.ts'

test('legacy notes tab opens Case Management on Process Notes', () => {
  assert.deepEqual(resolvePatientFileLocation({ tab: 'notes' }), {
    section: 'case_management',
    caseSection: 'process_notes',
  })
  assert.deepEqual(resolvePatientFileLocation({ section: 'Notes' }), {
    section: 'case_management',
    caseSection: 'process_notes',
  })
})

test('legacy history tab opens Case Management on History', () => {
  assert.deepEqual(resolvePatientFileLocation({ tab: 'history' }), {
    section: 'case_management',
    caseSection: 'history',
  })
  assert.deepEqual(resolvePatientFileLocation({ hash: '#history' }), {
    section: 'case_management',
    caseSection: 'history',
  })
})

test('notes sub-tab query still opens the matching Case Management section', () => {
  assert.deepEqual(resolvePatientFileLocation({ tab: 'notes', notes: 'session_feedback' }), {
    section: 'case_management',
    caseSection: 'session_feedback',
  })
  assert.deepEqual(resolvePatientFileLocation({ tab: 'reports' }), {
    section: 'case_management',
    caseSection: 'reports',
  })
})

test('clinical deep links fall back to Feedback when the role cannot view notes', () => {
  const location = resolveVisiblePatientFileLocation(
    resolvePatientFileLocation({ tab: 'notes' }),
    { canViewClinical: false, canViewFinance: true, canViewFeedback: true },
  )
  assert.deepEqual(location, { section: 'case_management', caseSection: 'session_feedback' })
})

test('legacy session feedback links open Feedback & Communication', () => {
  assert.deepEqual(resolvePatientFileLocation({ tab: 'session_feedback' }), {
    section: 'case_management',
    caseSection: 'session_feedback',
  })
  assert.deepEqual(resolvePatientFileLocation({ tab: 'feedback-communication' }), {
    section: 'case_management',
    caseSection: 'session_feedback',
  })
})
