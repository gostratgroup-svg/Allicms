import assert from 'node:assert/strict'
import test from 'node:test'
import {
  applyOverrides,
  buildEntries,
  cleanTitle,
  firstParagraph,
  isTechnicalChange,
  pullRequestNumber,
} from '../../scripts/generate-whats-new.mjs'
import { groupWhatsNewByDate, hasUnseenWhatsNew } from './whatsNew.ts'

test('squash subjects expose the pull request number and a clean title', () => {
  assert.equal(pullRequestNumber('Add practice forms (#35)'), 35)
  assert.equal(cleanTitle('Add practice forms (#35)'), 'Add practice forms')
  assert.equal(pullRequestNumber('Merge pull request #11 from example'), null)
})

test('the first body paragraph becomes the description', () => {
  const body = [
    'Staff can copy the Patient Link.',
    '',
    'A later technical paragraph.',
    '',
    'Co-authored-by: Someone <someone@example.com>',
  ].join('\n')
  assert.equal(firstParagraph(body), 'Staff can copy the Patient Link.')
})

test('technical pull requests are hidden automatically', () => {
  assert.equal(isTechnicalChange('chore: bump vite (#40)'), true)
  assert.equal(isTechnicalChange('ci: cache dependencies (#41)'), true)
  assert.equal(isTechnicalChange('Add booking calendar (#42)', 'test-only coverage'), true)
  assert.equal(isTechnicalChange('Wrap up a session (#29)'), false)
})

test('overrides can rewrite or hide an entry by pull request number', () => {
  const entries = buildEntries([
    {
      pr: 35,
      mergedAt: '2027-01-01T18:40:46.000Z',
      subject: 'Add patient onboarding notices (#35)',
      body: 'Technical migration notes.',
    },
    {
      pr: 40,
      mergedAt: '2027-01-01T12:00:00.000Z',
      subject: 'chore: update lockfile (#40)',
      body: 'Dependency refresh.',
    },
  ], {
    35: {
      title: 'See unfinished onboarding',
      description: 'Staff can see when onboarding is still outstanding.',
      area: 'Patient Link',
    },
  })
  assert.equal(entries.length, 1)
  assert.equal(entries[0]?.title, 'See unfinished onboarding')
  assert.equal(entries[0]?.area, 'Patient Link')
  assert.deepEqual(applyOverrides(entries, { 35: { hidden: true } }), [])
})

test('what is new groups newest dates first and notices unseen entries', () => {
  const groups = groupWhatsNewByDate([
    { pr: 35, mergedAt: '2027-01-01T18:40:46.000Z', title: 'Forms', description: 'Forms', area: 'Patient Link' },
    { pr: 18, mergedAt: '2026-12-30T03:40:22.000Z', title: 'Email logo', description: 'Logo', area: 'Practice' },
  ])
  assert.deepEqual(groups.map((group) => group.date), ['2027-01-01', '2026-12-30'])
  assert.equal(hasUnseenWhatsNew(groups[0].entries, null), true)
  assert.equal(hasUnseenWhatsNew(groups[0].entries, '2027-01-01T19:00:00.000Z'), false)
  assert.equal(hasUnseenWhatsNew([
    { pr: 35, mergedAt: '2027-01-01T20:40:46+02:00', title: 'Forms', description: 'Forms', area: 'Patient Link' },
  ], '2027-01-01T18:56:00.000Z'), false)
})
