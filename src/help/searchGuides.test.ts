import assert from 'node:assert/strict'
import test from 'node:test'
import { helpGuides } from './guides.ts'
import { filterHelpGuides, groupHelpGuides } from './searchGuides.ts'

test('help library keeps one guide for each requested topic', () => {
  assert.equal(helpGuides.length, 7)
  assert.deepEqual(
    helpGuides.map((guide) => guide.topic),
    [
      'Getting Started',
      'Bookings',
      'The Session Process',
      'Patients',
      'Notifications & Flags',
      'Finance & Invoices',
      'Practice Setup',
    ],
  )
  helpGuides.forEach((guide) => {
    assert.ok(guide.steps.length >= 3 && guide.steps.length <= 8)
    assert.ok(guide.summary.length > 0)
  })
})

test('help search matches titles, steps and keywords', () => {
  assert.equal(filterHelpGuides(helpGuides, '').length, 7)
  assert.deepEqual(
    filterHelpGuides(helpGuides, 'cancellation').map((guide) => guide.id),
    ['bookings'],
  )
  assert.deepEqual(
    filterHelpGuides(helpGuides, 'Save VAT').map((guide) => guide.id),
    ['practice-setup'],
  )
  assert.equal(filterHelpGuides(helpGuides, 'zzzz-missing').length, 0)
})

test('help guides stay grouped by topic after search', () => {
  const groups = groupHelpGuides(filterHelpGuides(helpGuides, 'invoice'))
  assert.ok(groups.some((group) => group.topic === 'Finance & Invoices'))
  assert.ok(groups.every((group) => group.guides.length > 0))
})
