import assert from 'node:assert/strict'
import test from 'node:test'
import {
  formatServiceDurationLabel,
  parseServiceDurationMinutes,
  serviceDurationSelectOptions,
} from './serviceDuration.ts'

test('service duration labels use the agreed wording', () => {
  assert.equal(formatServiceDurationLabel(10), '10 min')
  assert.equal(formatServiceDurationLabel(60), '1 hour')
  assert.equal(formatServiceDurationLabel(75), '1 hour 15 min')
  assert.equal(formatServiceDurationLabel(180), '3 hours')
})

test('an existing duration outside the list stays available', () => {
  const options = serviceDurationSelectOptions('50')
  assert.equal(options.some((option) => option.minutes === 50 && option.label === '50 min'), true)
  assert.equal(options.some((option) => option.minutes === 45), true)
})

test('blank duration stays optional and stored minutes stay numeric', () => {
  assert.equal(parseServiceDurationMinutes(''), null)
  assert.equal(parseServiceDurationMinutes('45'), 45)
  assert.equal(Number.isNaN(parseServiceDurationMinutes('1.5')), true)
})
