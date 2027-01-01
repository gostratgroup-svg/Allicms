import assert from 'node:assert/strict'
import test from 'node:test'
import {
  STAFF_MOTIVATIONS,
  formatSidebarDateTime,
  formatStaffGreeting,
  getDayPeriod,
  getStaffFirstName,
  pickStaffMotivation,
} from './greeting.ts'

test('staff greeting uses first name and Johannesburg time of day', () => {
  const morning = new Date('2027-01-01T06:30:00.000Z')
  const afternoon = new Date('2027-01-01T12:15:00.000Z')
  const evening = new Date('2027-01-01T17:06:00.000Z')

  assert.equal(getDayPeriod(morning, 'Africa/Johannesburg'), 'morning')
  assert.equal(getDayPeriod(afternoon, 'Africa/Johannesburg'), 'afternoon')
  assert.equal(getDayPeriod(evening, 'Africa/Johannesburg'), 'evening')
  assert.equal(formatStaffGreeting('Gerhard', evening, 'Africa/Johannesburg'), 'Good evening, Gerhard')
  assert.equal(getStaffFirstName('Gerhard', 'Gerhard Example'), 'Gerhard')
  assert.equal(getStaffFirstName(null, 'Lebo Mokoena'), 'Lebo')
})

test('sidebar clock uses the requested date and time format', () => {
  const stamp = formatSidebarDateTime(new Date('2027-01-01T17:06:00.000Z'), 'Africa/Johannesburg')
  assert.equal(stamp, 'Friday, 1 January 2027 · 19:06')
})

test('motivation list stays practical and complete', () => {
  assert.equal(STAFF_MOTIVATIONS.length, 30)
  assert.equal(pickStaffMotivation(0), STAFF_MOTIVATIONS[0])
  assert.equal(pickStaffMotivation(0.999), STAFF_MOTIVATIONS[29])
  for (const line of STAFF_MOTIVATIONS) {
    assert.ok(line.length > 12)
    assert.doesNotMatch(line, /\b(god|jesus|pray|diagnos|cure|heal)\b/i)
  }
})
