import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import {
  applyOverrides,
  buildEntries,
  cleanTitle,
  curatedOverride,
  firstParagraph,
  isTechnicalChange,
  pullRequestNumber,
} from '../../scripts/generate-whats-new.mjs'
import { groupWhatsNewByDate, hasUnseenWhatsNew, whatsNewEntryProblems, type WhatsNewEntry } from './whatsNew.ts'

const feed = JSON.parse(readFileSync(new URL('../generated/whatsNew.json', import.meta.url), 'utf8')) as { entries: WhatsNewEntry[] }
const overrides = JSON.parse(readFileSync(new URL('../content/whats-new-overrides.json', import.meta.url), 'utf8')) as Record<string, { hidden?: boolean; title?: string; description?: string; steps?: string[] }>

test('squash subjects expose the pull request number and a clean title', () => {
  assert.equal(pullRequestNumber('Add practice forms (#35)'), 35)
  assert.equal(cleanTitle('Add practice forms (#35)'), 'Add practice forms')
  assert.equal(pullRequestNumber('Merge pull request #11 from example'), null)
})

test('the first body paragraph helper still strips later notes', () => {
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

test('a merged pull request without a curated entry is left out', () => {
  const warnings: string[] = []
  const entries = buildEntries([
    {
      pr: 41,
      mergedAt: '2027-01-01T19:44:14.000Z',
      subject: 'Compact onboarding notices and restyle Patient Link onboarding (#41)',
      body: '<!-- CURSOR_AGENT_PR_BODY_BEGIN --> ## Summary - raw agent text',
    },
    {
      pr: 40,
      mergedAt: '2027-01-01T12:00:00.000Z',
      subject: 'chore: update lockfile (#40)',
      body: 'Dependency refresh.',
    },
  ], {
    41: {
      title: 'You can now follow a shorter onboarding notice',
      description: 'Staff can spot unfinished onboarding quickly.',
      steps: ['Open a Patient File.'],
      area: 'Patient Link',
    },
  }, (message: string) => warnings.push(message))

  assert.equal(entries.length, 1)
  assert.equal(entries[0]?.title, 'You can now follow a shorter onboarding notice')
  assert.equal(entries[0]?.description.includes('CURSOR'), false)
  assert.equal(entries[0]?.description.includes('##'), false)
  assert.deepEqual(warnings, [])
})

test('raw pull request text is never used when the curated entry is missing', () => {
  const warnings: string[] = []
  const entries = buildEntries([
    {
      pr: 99,
      mergedAt: '2027-01-01T19:44:14.000Z',
      subject: 'Compact onboarding notices (#99)',
      body: '<!-- CURSOR_AGENT_PR_BODY_BEGIN --> ## Summary',
    },
  ], {}, (message: string) => warnings.push(message))

  assert.deepEqual(entries, [])
  assert.equal(warnings.length, 1)
  assert.match(warnings[0] ?? '', /leaving out pull request 99/)
})

test('overrides can hide an entry and cannot fall back to the raw title', () => {
  const curated = curatedOverride({
    title: 'You can now give each therapist a calendar colour',
    description: 'Booking cards use that colour.',
    steps: ['Open Practice Setup.'],
    area: 'Bookings',
  })
  assert.equal(curated?.title, 'You can now give each therapist a calendar colour')
  assert.equal(curatedOverride({ title: 'Each therapist has a calendar colour', description: 'Old copy', area: 'Bookings' }), null)

  const entries = applyOverrides([
    {
      pr: 40,
      mergedAt: '2027-01-01T19:12:39.000Z',
      title: 'Add therapist calendar colours',
      description: 'Raw body',
      area: 'Bookings',
    },
  ], {
    40: { hidden: true },
  })
  assert.deepEqual(entries, [])
})

test('rendered What\'s new entries stay staff-friendly', () => {
  const rendered = feed.entries
  assert.ok(rendered.length > 0)
  for (const entry of rendered) {
    assert.deepEqual(whatsNewEntryProblems(entry), [], `${entry.title}`)
    assert.equal(entry.title.startsWith('You can now '), true)
  }

  for (const [pr, override] of Object.entries(overrides)) {
    if (override && typeof override === 'object' && 'hidden' in override && override.hidden) continue
    assert.deepEqual(
      whatsNewEntryProblems({
        title: override.title ?? '',
        description: override.description ?? '',
        steps: override.steps ?? [],
      }),
      [],
      `override ${pr}`,
    )
  }
})

test('banned words match whole words in titles and body text only', () => {
  assert.deepEqual(whatsNewEntryProblems({
    title: 'You can now open Practice and Patients',
    description: 'Staff can share a Patient Link from the practice.',
    steps: ['Open Practice, then Patients.'],
  }), [])

  assert.ok(whatsNewEntryProblems({
    title: 'You can now read the PR body',
    description: 'This mentions RPC and a migration.',
    steps: ['Copy the sha from CURSOR notes.'],
  }).length > 0)

  assert.ok(whatsNewEntryProblems({
    title: 'You can now see `code`',
    description: '<!-- hidden --> and ## Summary',
    steps: ['Open Overview.'],
  }).length > 0)
})

test('what is new groups newest dates first and notices unseen entries', () => {
  const groups = groupWhatsNewByDate([
    { pr: 35, mergedAt: '2027-01-01T18:40:46.000Z', title: 'You can now collect forms', description: 'Forms help onboarding.', steps: ['Open Forms.'], area: 'Patient Link' },
    { pr: 18, mergedAt: '2026-12-30T03:40:22.000Z', title: 'You can now send the practice logo', description: 'Emails show the logo.', steps: ['Open Branding.'], area: 'Practice' },
  ])
  assert.deepEqual(groups.map((group) => group.date), ['2027-01-01', '2026-12-30'])
  assert.equal(hasUnseenWhatsNew(groups[0].entries, null), true)
  assert.equal(hasUnseenWhatsNew(groups[0].entries, '2027-01-01T19:00:00.000Z'), false)
  assert.equal(hasUnseenWhatsNew([
    { pr: 35, mergedAt: '2027-01-01T20:40:46+02:00', title: 'You can now collect forms', description: 'Forms help onboarding.', steps: ['Open Forms.'], area: 'Patient Link' },
  ], '2027-01-01T18:56:00.000Z'), false)
})

test('the generated feed file is valid JSON with steps', () => {
  const parsed = JSON.parse(readFileSync(new URL('../generated/whatsNew.json', import.meta.url), 'utf8'))
  assert.ok(Array.isArray(parsed.entries))
  assert.ok(parsed.entries.every((entry: { steps?: string[] }) => Array.isArray(entry.steps) && entry.steps.length > 0))
})
