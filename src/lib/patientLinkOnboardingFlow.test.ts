import assert from 'node:assert/strict'
import test from 'node:test'
import {
  emptyOnboardingAnswers,
  intakeSubmitPayload,
  onboardingSteps,
  onboardingWelcomeCopy,
  validateOnboardingStep,
} from './patientLinkOnboardingFlow.ts'

test('onboarding steps include intake sections, one screen per form, then consent and review', () => {
  assert.deepEqual(
    onboardingSteps({ detailsSubmitted: false, forms: [{ form_id: 'form-1', name: 'Intake', questions: [] }] }),
    ['welcome', 'about', 'contact', 'address', 'medical', 'guardian', 'form:form-1', 'consent', 'review'],
  )
  assert.deepEqual(
    onboardingSteps({ detailsSubmitted: true, forms: [{ form_id: 'form-1', name: 'Intake', questions: [] }] }),
    ['welcome', 'form:form-1', 'review'],
  )
})

test('medical aid and consent steps ask for the missing answers', () => {
  const answers = emptyOnboardingAnswers()
  assert.equal(validateOnboardingStep('medical', answers), 'Please tell us whether you have medical aid.')
  answers.has_medical_aid = true
  assert.equal(validateOnboardingStep('medical', answers), 'Please add the medical aid scheme.')
  answers.medical_aid_name = 'Example Medical Aid'
  answers.medical_aid_number = '123456'
  assert.equal(validateOnboardingStep('medical', answers), '')
  assert.equal(validateOnboardingStep('consent', answers), 'Please tick the consent box to continue.')
  answers.popia_accepted = true
  assert.equal(validateOnboardingStep('consent', answers), 'Please type your full name.')
  answers.signed_by_name = 'Charl Spurgon'
  assert.equal(validateOnboardingStep('consent', answers), 'Please sign in the signature box.')
})

test('the single consent tick still submits the POPIA acknowledgement', () => {
  const answers = {
    ...emptyOnboardingAnswers(),
    popia_accepted: true,
    signed_by_name: 'Charl Spurgon',
    signature_png: `data:image/png;base64,${'A'.repeat(140)}`,
  }
  const payload = intakeSubmitPayload(answers, 'Charl Spurgon')
  assert.equal(payload.popia_accepted, true)
  assert.equal(payload.signed_by_name, 'Charl Spurgon')
  assert.equal(payload.signature_png, answers.signature_png)
})

test('imported patients still confirm details and keep the consent step', () => {
  assert.deepEqual(
    onboardingSteps({ detailsSubmitted: false, forms: [] }),
    ['welcome', 'about', 'contact', 'address', 'medical', 'guardian', 'consent', 'review'],
  )
  assert.equal(onboardingWelcomeCopy(true).startLabel, 'Confirm details')
  assert.match(onboardingWelcomeCopy(true).body, /already added your information/)
  const answers = emptyOnboardingAnswers()
  answers.popia_accepted = true
  answers.signed_by_name = 'Charl Spurgon'
  assert.equal(validateOnboardingStep('consent', answers), 'Please sign in the signature box.')
})

test('choosing Myself submits the patient as the responsible person', () => {
  const answers = {
    ...emptyOnboardingAnswers(),
    preferred_name: 'Charl',
    email: 'charl.spurgon@example.test',
    phone: '021 555 0101',
    responsible_choice: 'myself' as const,
    popia_accepted: true,
    signed_by_name: 'Charl Spurgon',
  }
  const payload = intakeSubmitPayload(answers, 'Charl Spurgon')
  assert.equal(payload.guardian_full_name, 'Charl Spurgon')
  assert.equal(payload.guardian_relationship, 'self')
  assert.equal(payload.guardian_email, 'charl.spurgon@example.test')
})
