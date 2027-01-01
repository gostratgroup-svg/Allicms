import assert from 'node:assert/strict'
import test from 'node:test'
import {
  THERAPIST_CALENDAR_COLOUR_PRESETS,
  calendarColourName,
  contrastingSwatchInk,
  isValidCalendarColour,
  normalizeCalendarColour,
  pickLeastUsedCalendarColour,
  therapistColourOrNeutral,
  therapistsShownForLegend,
} from './therapistCalendarColour.ts'

test('calendar colour presets include brand navy and orange families and stay distinct', () => {
  const hexes = THERAPIST_CALENDAR_COLOUR_PRESETS.map((preset) => preset.hex)
  assert.equal(THERAPIST_CALENDAR_COLOUR_PRESETS.length, 12)
  assert.equal(new Set(hexes).size, 12)
  assert.ok(hexes.includes('#221672'))
  assert.ok(hexes.includes('#E06A32'))
  THERAPIST_CALENDAR_COLOUR_PRESETS.forEach((preset) => {
    assert.equal(isValidCalendarColour(preset.hex), true)
    assert.ok(preset.name.length > 0)
  })
})

test('calendar colour validation accepts preset and custom hex values', () => {
  assert.equal(isValidCalendarColour('#221672'), true)
  assert.equal(isValidCalendarColour('#fc844c'), true)
  assert.equal(normalizeCalendarColour('#fc844c'), '#FC844C')
  assert.equal(isValidCalendarColour('navy'), false)
  assert.equal(isValidCalendarColour('#123'), false)
  assert.equal(normalizeCalendarColour(''), null)
  assert.equal(calendarColourName('#221672'), 'Navy')
  assert.equal(calendarColourName('#FC844C'), '#FC844C')
  assert.equal(therapistColourOrNeutral(null), null)
})

test('least-used preset assignment prefers unused brand colours first', () => {
  assert.equal(pickLeastUsedCalendarColour([]), '#221672')
  assert.equal(pickLeastUsedCalendarColour(['#221672', '#221672', '#3D4F9F']), '#E06A32')
  assert.equal(
    pickLeastUsedCalendarColour(THERAPIST_CALENDAR_COLOUR_PRESETS.map((preset) => preset.hex)),
    '#221672',
  )
})

test('swatch ink stays readable on navy and coral presets', () => {
  assert.equal(contrastingSwatchInk('#221672'), '#ffffff')
  assert.equal(contrastingSwatchInk('#E06A32'), '#151233')
  assert.equal(contrastingSwatchInk(null), '#151233')
})

test('legend is shown only when more than one therapist is visible', () => {
  assert.deepEqual(therapistsShownForLegend([{ id: 'one' }]), [])
  assert.equal(therapistsShownForLegend([{ id: 'one' }, { id: 'two' }]).length, 2)
})
