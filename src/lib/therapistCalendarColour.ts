export type TherapistCalendarColourPreset = {
  id: string
  name: string
  hex: string
}

export const THERAPIST_CALENDAR_COLOUR_PRESETS: TherapistCalendarColourPreset[] = [
  { id: 'navy', name: 'Navy', hex: '#221672' },
  { id: 'indigo', name: 'Indigo', hex: '#3D4F9F' },
  { id: 'coral', name: 'Coral', hex: '#E06A32' },
  { id: 'amber', name: 'Amber', hex: '#C9841A' },
  { id: 'teal', name: 'Teal', hex: '#0F766E' },
  { id: 'forest', name: 'Forest', hex: '#2F6B3A' },
  { id: 'berry', name: 'Berry', hex: '#9D174D' },
  { id: 'violet', name: 'Violet', hex: '#6D28D9' },
  { id: 'sky', name: 'Sky', hex: '#0369A1' },
  { id: 'rose', name: 'Rose', hex: '#BE185D' },
  { id: 'olive', name: 'Olive', hex: '#4D7C0F' },
  { id: 'slate', name: 'Slate', hex: '#475569' },
]

export const THERAPIST_CALENDAR_COLOUR_PRESET_HEXES = THERAPIST_CALENDAR_COLOUR_PRESETS.map((preset) => preset.hex)

const HEX_COLOUR_PATTERN = /^#[0-9A-Fa-f]{6}$/
const DARK_TEXT = '#151233'
const LIGHT_TEXT = '#ffffff'

export function isValidCalendarColour(value: string | null | undefined): value is string {
  return typeof value === 'string' && HEX_COLOUR_PATTERN.test(value.trim())
}

export function normalizeCalendarColour(value: string | null | undefined) {
  if (!isValidCalendarColour(value)) return null
  return value.trim().toUpperCase()
}

export function calendarColourPreset(value: string | null | undefined) {
  const normalized = normalizeCalendarColour(value)
  if (!normalized) return null
  return THERAPIST_CALENDAR_COLOUR_PRESETS.find((preset) => preset.hex === normalized) ?? null
}

export function calendarColourName(value: string | null | undefined) {
  const preset = calendarColourPreset(value)
  if (preset) return preset.name
  const normalized = normalizeCalendarColour(value)
  return normalized ?? 'No colour'
}

function hexToRgb(hex: string) {
  const normalized = normalizeCalendarColour(hex)
  if (!normalized) return null
  return {
    red: Number.parseInt(normalized.slice(1, 3), 16),
    green: Number.parseInt(normalized.slice(3, 5), 16),
    blue: Number.parseInt(normalized.slice(5, 7), 16),
  }
}

function channelLuminance(channel: number) {
  const value = channel / 255
  return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
}

function relativeLuminance(hex: string) {
  const rgb = hexToRgb(hex)
  if (!rgb) return 0
  return (0.2126 * channelLuminance(rgb.red)) + (0.7152 * channelLuminance(rgb.green)) + (0.0722 * channelLuminance(rgb.blue))
}

function contrastRatio(first: string, second: string) {
  const lighter = Math.max(relativeLuminance(first), relativeLuminance(second))
  const darker = Math.min(relativeLuminance(first), relativeLuminance(second))
  return (lighter + 0.05) / (darker + 0.05)
}

export function contrastingSwatchInk(background: string | null | undefined) {
  const colour = normalizeCalendarColour(background)
  if (!colour) return DARK_TEXT
  return contrastRatio(colour, LIGHT_TEXT) >= contrastRatio(colour, DARK_TEXT) ? LIGHT_TEXT : DARK_TEXT
}

export function pickLeastUsedCalendarColour(usedColours: Array<string | null | undefined>) {
  const counts = new Map(THERAPIST_CALENDAR_COLOUR_PRESET_HEXES.map((hex) => [hex, 0]))
  usedColours.forEach((colour) => {
    const normalized = normalizeCalendarColour(colour)
    if (normalized && counts.has(normalized)) {
      counts.set(normalized, (counts.get(normalized) ?? 0) + 1)
    }
  })

  return THERAPIST_CALENDAR_COLOUR_PRESETS.reduce((leastUsed, preset) => {
    const currentCount = counts.get(preset.hex) ?? 0
    const leastCount = counts.get(leastUsed.hex) ?? 0
    return currentCount < leastCount ? preset : leastUsed
  }).hex
}

export function therapistColourOrNeutral(value: string | null | undefined) {
  return normalizeCalendarColour(value)
}

export function therapistColourStyle(value: string | null | undefined) {
  const colour = therapistColourOrNeutral(value)
  if (!colour) return undefined
  return { ['--therapist-colour' as string]: colour }
}

export function therapistsShownForLegend<T extends { id: string }>(therapists: T[]) {
  return therapists.length > 1 ? therapists : []
}
