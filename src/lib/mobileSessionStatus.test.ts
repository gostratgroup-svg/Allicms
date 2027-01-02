import assert from 'node:assert/strict'
import test from 'node:test'
import {
  ageFromDateOfBirth,
  formatAgeLabel,
  formatSessionCountdown,
  getMobileSessionPill,
} from './mobileSessionStatus.ts'

const timeZone = 'Africa/Johannesburg'

test('mobile pills follow the daily statuses staff expect', () => {
  const now = new Date('2027-01-02T08:00:00+02:00')
  assert.equal(getMobileSessionPill({
    bookingStatus: 'confirmed',
    startAt: '2027-01-02T09:00:00+02:00',
    endAt: '2027-01-02T10:00:00+02:00',
    now,
    timeZone,
  }), 'upcoming')
  assert.equal(getMobileSessionPill({
    bookingStatus: 'checked_in',
    startAt: '2027-01-02T09:00:00+02:00',
    endAt: '2027-01-02T10:00:00+02:00',
    now: new Date('2027-01-02T09:10:00+02:00'),
    timeZone,
  }), 'checked_in')
  assert.equal(getMobileSessionPill({
    sessionStatus: 'completed',
    bookingStatus: 'completed',
    startAt: '2027-01-02T09:00:00+02:00',
    endAt: '2027-01-02T10:00:00+02:00',
    now: new Date('2027-01-02T10:05:00+02:00'),
    timeZone,
  }), 'done')
  assert.equal(getMobileSessionPill({
    bookingStatus: 'confirmed',
    startAt: '2027-01-02T09:00:00+02:00',
    endAt: '2027-01-02T10:00:00+02:00',
    now: new Date('2027-01-02T10:05:00+02:00'),
    timeZone,
    needsWrapUp: true,
  }), 'needs_wrap_up')
})

test('countdown copy stays short on a phone', () => {
  const now = new Date('2027-01-02T08:00:00+02:00')
  assert.equal(formatSessionCountdown('2027-01-02T08:25:00+02:00', now), 'in 25 min')
  assert.equal(formatSessionCountdown('2027-01-02T09:10:00+02:00', now), 'in 1 h 10 min')
  assert.equal(formatSessionCountdown('2027-01-02T08:00:00+02:00', now), 'Starting now')
})

test('age is derived from date of birth', () => {
  const now = new Date('2027-01-02T12:00:00+02:00')
  assert.equal(ageFromDateOfBirth('2018-06-12', now), 8)
  assert.equal(formatAgeLabel('2018-06-12', now), '8 years old')
  assert.equal(formatAgeLabel(null, now), 'Age not recorded')
})
