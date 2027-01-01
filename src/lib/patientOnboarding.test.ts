import assert from 'node:assert/strict'
import test from 'node:test'
import {
  derivePatientOnboardingStatus,
  onboardingTodoTitle,
  patientOnboardingIsOutstanding,
  staffPatientLinkUrl,
} from './patientOnboarding.ts'
import {
  matchStandardOnboardingField,
  moveQuestion,
  emptyPracticeFormQuestion,
} from './practiceForms.ts'

test('onboarding status is derived from existing intake timestamps', () => {
  assert.equal(derivePatientOnboardingStatus({}), 'not_sent')
  assert.equal(derivePatientOnboardingStatus({ intake_sent_at: '2027-01-01T08:00:00Z' }), 'sent')
  assert.equal(derivePatientOnboardingStatus({ has_patient_link: true }), 'sent')
  assert.equal(derivePatientOnboardingStatus({ intake_started_at: '2027-01-01T09:00:00Z' }), 'in_progress')
  assert.equal(derivePatientOnboardingStatus({ intake_completed_at: '2027-01-01T10:00:00Z', intake_started_at: '2027-01-01T09:00:00Z' }), 'completed')
})

test('outstanding onboarding stays visible until completed', () => {
  assert.equal(patientOnboardingIsOutstanding('not_sent'), true)
  assert.equal(patientOnboardingIsOutstanding('completed'), false)
})

test('staff Patient Link URLs use the current app origin', () => {
  assert.equal(staffPatientLinkUrl('willowdemo1', 'https://app.allidesk.co.za'), 'https://app.allidesk.co.za/p/willowdemo1')
  assert.equal(staffPatientLinkUrl('otp-token', 'https://app.allidesk.co.za'), '')
})

test('onboarding to-do titles stay within the personal to-do limit', () => {
  assert.equal(onboardingTodoTitle('Ami Cole', '02 Jan 2027'), 'Send onboarding link to Ami Cole before 02 Jan 2027')
})

test('builder warns when a question resembles a standard onboarding field', () => {
  assert.equal(matchStandardOnboardingField('What is your date of birth?')?.key, 'date_of_birth')
  assert.equal(matchStandardOnboardingField('Medical aid number')?.key, 'medical_aid_number')
  assert.equal(matchStandardOnboardingField('Favourite colour'), null)
})

test('questions can be reordered', () => {
  const questions = [emptyPracticeFormQuestion(1), emptyPracticeFormQuestion(2)]
  questions[0].question_text = 'First'
  questions[1].question_text = 'Second'
  const moved = moveQuestion(questions, 1, -1)
  assert.equal(moved[0].question_text, 'Second')
  assert.equal(moved[0].display_order, 1)
})
