import assert from 'node:assert/strict'
import test from 'node:test'
import {
  defaultFeedbackRecipients,
  formatFeedbackEmailStatus,
  listFeedbackRecipientOptions,
  previewFeedbackEmail,
  resolveFeedbackRecipient,
  uniqueFeedbackEmails,
  validateFeedbackAttachment,
} from './feedbackCommunication.ts'
import { fictionalPracticeResources, toShareableResource } from './resources.ts'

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
  const formatted = previewFeedbackEmail({
    practiceName: 'Harbour Allied Health',
    subject: 'Home practice for this week',
    body: 'Please try **turn-taking** twice a day.',
  })
  assert.match(formatted.html, /<strong>turn-taking<\/strong>/)
  assert.doesNotMatch(formatted.html, /\*\*turn-taking\*\*/)
  assert.match(preview.html, /Harbour Allied Health/)
  assert.match(preview.html, /Powered by AlliDesk/)
  assert.match(preview.html, /https:\/\/allidesk.co.za/)
})

test('feedback recipients prefill the patient email and list saved contacts', () => {
  const patient = { email: 'ami.cole@example.test', first_name: 'Amina', preferred_name: 'Ami', patient_type: 'child' }
  const contacts = [
    { id: 'party-1', email: 'jordan.cole@example.test', full_name: 'Jordan Cole', is_billing_contact: true, is_primary: true, relationship_to_patient: 'parent' },
    { id: 'party-2', email: 'sam.cole@example.test', full_name: 'Sam Cole', is_billing_contact: false, is_primary: false, relationship_to_patient: 'guardian' },
  ]
  assert.deepEqual(defaultFeedbackRecipients(patient, contacts), [{ email: 'ami.cole@example.test', label: 'Ami' }])
  assert.equal(listFeedbackRecipientOptions(patient, contacts).length, 3)
  assert.deepEqual(uniqueFeedbackEmails(['Ami.Cole@example.test', 'ami.cole@example.test']), ['ami.cole@example.test'])
})

test('feedback resource attachments use the public share route for documents', () => {
  const document = fictionalPracticeResources().find((resource) => resource.resource_type === 'document')
  assert.ok(document)
  const shareable = toShareableResource(document, 'https://app.allidesk.co.za')
  assert.equal(shareable.shareUrl, `https://app.allidesk.co.za/r/${document.share_token}`)
})

test('feedback attachments accept pdf, docx and images under 10 MB', () => {
  assert.equal(validateFeedbackAttachment({ name: 'home.pdf', size: 1200 } as File), '')
  assert.equal(validateFeedbackAttachment({ name: 'notes.docx', size: 1200 } as File), '')
  assert.match(validateFeedbackAttachment({ name: 'sheet.xlsx', size: 1200 } as File), /PDF, DOCX or image/)
  assert.match(validateFeedbackAttachment({ name: 'scan.pdf', size: 11 * 1024 * 1024 } as File), /10 MB/)
})
