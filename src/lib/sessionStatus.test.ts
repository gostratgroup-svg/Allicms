import assert from 'node:assert/strict'
import test from 'node:test'
import {
  getDisplayedSessionStatus,
  hasSessionEnded,
  parsePracticeDateTime,
} from './sessionStatus.ts'

const johannesburg = 'Africa/Johannesburg'

test('naive practice times are interpreted in Africa/Johannesburg', () => {
  const parsed = parsePracticeDateTime('2027-01-01T14:00:00', johannesburg)
  assert.equal(parsed?.toISOString(), '2027-01-01T12:00:00.000Z')
})

test('timestamps with an explicit offset stay absolute', () => {
  const parsed = parsePracticeDateTime('2027-01-01T14:00:00+02:00', johannesburg)
  assert.equal(parsed?.toISOString(), '2027-01-01T12:00:00.000Z')
})

test('future bookings stay not started', () => {
  const displayed = getDisplayedSessionStatus({
    sessionStatus: 'not_started',
    bookingStatus: 'scheduled',
    startAt: '2027-01-01T15:00:00+02:00',
    endAt: '2027-01-01T16:00:00+02:00',
    now: new Date('2027-01-01T12:30:00.000Z'),
    timeZone: johannesburg,
  })
  assert.equal(displayed.key, 'not_started')
  assert.equal(displayed.label, 'Not started')
})

test('a booking is in session from its start time until the end time', () => {
  const atStart = getDisplayedSessionStatus({
    sessionStatus: 'not_started',
    bookingStatus: 'confirmed',
    startAt: '2027-01-01T14:00:00',
    endAt: '2027-01-01T15:00:00',
    now: new Date('2027-01-01T12:00:00.000Z'),
    timeZone: johannesburg,
  })
  const during = getDisplayedSessionStatus({
    sessionStatus: 'ready',
    bookingStatus: 'scheduled',
    startAt: '2027-01-01T14:00:00+02:00',
    endAt: '2027-01-01T15:00:00+02:00',
    now: new Date('2027-01-01T12:20:00.000Z'),
    timeZone: johannesburg,
  })
  assert.equal(atStart.key, 'in_session')
  assert.equal(atStart.label, 'In session')
  assert.equal(during.key, 'in_session')
})

test('after the end time an unfinished session awaits completion', () => {
  const displayed = getDisplayedSessionStatus({
    sessionStatus: 'not_started',
    bookingStatus: 'scheduled',
    startAt: '2027-01-01T14:00:00+02:00',
    endAt: '2027-01-01T15:00:00+02:00',
    now: new Date('2027-01-01T13:00:00.000Z'),
    timeZone: johannesburg,
  })
  assert.equal(displayed.key, 'awaiting_completion')
  assert.equal(displayed.label, 'Awaiting completion')
  assert.equal(hasSessionEnded('2027-01-01T15:00:00+02:00', new Date('2027-01-01T13:00:00.000Z'), johannesburg), true)
})

test('completed, cancelled and no-show statuses stay terminal', () => {
  const shared = {
    startAt: '2027-01-01T14:00:00+02:00',
    endAt: '2027-01-01T15:00:00+02:00',
    now: new Date('2027-01-01T13:30:00.000Z'),
    timeZone: johannesburg,
  }
  assert.equal(getDisplayedSessionStatus({ ...shared, sessionStatus: 'completed' }).key, 'completed')
  assert.equal(getDisplayedSessionStatus({ ...shared, sessionStatus: 'cancelled' }).key, 'cancelled')
  assert.equal(getDisplayedSessionStatus({ ...shared, bookingStatus: 'no_show', sessionStatus: 'not_started' }).key, 'no_show')
})

test('paused and reopened sessions keep their explicit status', () => {
  const shared = {
    startAt: '2027-01-01T14:00:00+02:00',
    endAt: '2027-01-01T15:00:00+02:00',
    now: new Date('2027-01-01T12:15:00.000Z'),
    timeZone: johannesburg,
  }
  assert.equal(getDisplayedSessionStatus({ ...shared, sessionStatus: 'paused' }).key, 'paused')
  assert.equal(getDisplayedSessionStatus({ ...shared, sessionStatus: 'reopened' }).key, 'reopened')
})

test('missing start times fall back to the stored status', () => {
  const displayed = getDisplayedSessionStatus({
    sessionStatus: 'not_started',
    now: new Date('2027-01-01T12:00:00.000Z'),
    timeZone: johannesburg,
  })
  assert.equal(displayed.key, 'not_started')
})
