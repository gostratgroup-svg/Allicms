import assert from 'node:assert/strict'
import test from 'node:test'
import { fictionalPracticeResources } from './resources.ts'
import { buildResourceDocumentPdfBytes, resourcePdfFilename } from './resourceDocumentPdf.ts'

test('document PDF bytes include the branded title and stay a PDF', () => {
  const resource = fictionalPracticeResources().find((item) => item.resource_type === 'document')!
  const bytes = buildResourceDocumentPdfBytes(resource, {
    practiceName: 'Harbour Kids Therapy',
    logoUrl: '',
    primaryColour: '#23176F',
    secondaryColour: '#F4F2FB',
    accentColour: '#FF8247',
    address: '',
    phone: '',
    email: '',
    website: '',
    registrationNumber: '',
    practiceNumber: '',
  })
  const text = new TextDecoder().decode(bytes)
  assert.equal(text.startsWith('%PDF-1.4'), true)
  assert.match(text, /Home programme: morning regulation/)
  assert.match(text, /Harbour Kids Therapy/)
  assert.equal(resourcePdfFilename(resource.title), 'home-programme-morning-regulation.pdf')
})
