import assert from 'node:assert/strict'
import test from 'node:test'
import {
  clockPartsInTimeZone,
  formatClockDateTime,
  formatClockDateTimeRange,
  formatClockTime,
  formatClockTimeRange,
  overviewBookingCalendarHref,
} from './formatTime.ts'

test('clock times stay in 24-hour format for South African practices', () => {
  const afternoon = '2027-01-02T12:30:00.000Z'
  assert.equal(formatClockTime(afternoon, 'Africa/Johannesburg'), '14:30')
  assert.equal(formatClockTime('2027-01-02T07:05:00.000Z', 'Africa/Johannesburg'), '09:05')
  assert.doesNotMatch(formatClockTime(afternoon, 'Africa/Johannesburg'), /am|pm/i)
})

test('date times keep a short date and 24-hour clock', () => {
  const stamp = formatClockDateTime('2027-01-02T12:30:00.000Z', 'Africa/Johannesburg')
  assert.match(stamp, /2027/)
  assert.match(stamp, /14:30/)
  assert.doesNotMatch(stamp, /am|pm/i)
})

test('time ranges use 24-hour clocks', () => {
  assert.equal(
    formatClockTimeRange('2027-01-02T12:30:00.000Z', '2027-01-02T13:15:00.000Z', 'Africa/Johannesburg'),
    '14:30 – 15:15',
  )
  assert.match(
    formatClockDateTimeRange('2027-01-02T12:30:00.000Z', '2027-01-02T13:15:00.000Z', 'Africa/Johannesburg'),
    /14:30 – 15:15/,
  )
})

test('clock parts follow the practice timezone rather than the browser clock', () => {
  assert.deepEqual(clockPartsInTimeZone('2027-01-02T12:00:00.000Z', 'Africa/Johannesburg'), {
    dateKey: '2027-01-02',
    hour: 14,
    minute: 0,
    minutes: 14 * 60,
    time: '14:00',
  })
})

test('overview booking links open the week calendar', () => {
  assert.equal(
    overviewBookingCalendarHref('bkg-ami-today', '2027-01-02'),
    '/bookings?booking=bkg-ami-today&date=2027-01-02&view=week',
  )
})
