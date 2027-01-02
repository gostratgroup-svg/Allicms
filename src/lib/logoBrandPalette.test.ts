import assert from 'node:assert/strict'
import test from 'node:test'
import { pickBrandPaletteFromPixels } from './logoBrandPalette.ts'

function pixel(red: number, green: number, blue: number, alpha = 255) {
  return [red, green, blue, alpha]
}

function repeat(values: number[], count: number) {
  return Array.from({ length: count }, () => values).flat()
}

test('picks brand colours from opaque logo pixels and ignores transparency, white and black', () => {
  const pixels = [
    ...repeat(pixel(0, 0, 0, 0), 20),
    ...repeat(pixel(255, 255, 255), 20),
    ...repeat(pixel(8, 8, 8), 8),
    ...repeat(pixel(16, 122, 112), 30),
    ...repeat(pixel(232, 93, 74), 12),
  ]

  const palette = pickBrandPaletteFromPixels(pixels)
  assert.equal(palette.primary, '#108070')
  assert.equal(palette.accent, '#F06050')
  assert.match(palette.secondary, /^#[0-9A-F]{6}$/)
  assert.notEqual(palette.secondary, palette.primary)
  assert.equal(palette.analysis?.hasTransparency, true)
})

test('still finds a brand colour in a transparent PNG-style sample', () => {
  const pixels = [
    ...repeat(pixel(0, 0, 0, 0), 40),
    ...repeat(pixel(36, 72, 168, 255), 16),
  ]
  const palette = pickBrandPaletteFromPixels(pixels)
  assert.equal(palette.primary, '#2050B0')
  assert.ok(palette.secondary)
  assert.ok(palette.accent)
})
