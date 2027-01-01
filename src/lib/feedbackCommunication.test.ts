import assert from 'node:assert/strict'
import test from 'node:test'
import {
  formatFeedbackEmailStatus,
  previewFeedbackEmail,
  resolveFeedbackRecipient,
} from './feedbackCommunication.ts'

test('feedback email status uses the no-email wording from Case Management', () => {
  assert.equal(formatFeedbackEmailStatus('not_emailed_no_email'), 'Not emailed: no email on file')
  assert.equal(formatFeedbackEmailStatus('accepted'), 'Email sent')
})

test('feedback recipient prefers the patient email, then a child guardian', () => {
  assert.equal(resolveFeedbackRecipient({ email: 'ami.cole@example.test', patient_type: 'adult' }, []).email, 'ami.cole@example.test')
  assert.equal(resolveFeedbackRecipient(
    { email: null, patient_type: 'child' },
    [{ id: 'party-1', email: 'jordan.cole@example.test', is_billing_contact: true, is_primary: true, relationship_to_patient: 'parent' }],
  ).email, 'jordan.cole@example.test')
  assert.equal(resolveFeedbackRecipient({ email: null, patient_type: 'adult' }, []).email, null)
})

test('feedback email preview uses the subject, body and AlliDesk footer', () => {
  const preview = previewFeedbackEmail({
    practiceName: 'Harbour Allied Health',
    subject: 'Home practice for this week',
    body: 'Please try the breathing exercise twice a day.',
    branding: { headerName: 'Harbour Allied Health', primaryColour: '#23176F', secondaryColour: '#FF8247' },
  })
  assert.equal(preview.subject, 'Home practice for this week')
  assert.match(preview.html, /Please try the breathing exercise twice a day/)
  assert.match(preview.html, /Harbour Allied Health/)
  assert.match(preview.html, /Powered by AlliDesk/)
  assert.match(preview.html, /https:\/\/allidesk.co.za/)
})
