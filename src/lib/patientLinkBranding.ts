import { safeBrandColour } from './notifications/practiceEmailBranding.ts'

export type PatientLinkBrandingInput = {
  logo_url?: string | null
  primary_colour?: string | null
  secondary_colour?: string | null
  accent_colour?: string | null
  patient_link_branding_enabled?: boolean | null
}

export type PatientLinkTheme = {
  branded: boolean
  primary: string
  secondary: string
  accent: string
  page: string
  surface: string
  text: string
  muted: string
  headerInk: string
  headerMuted: string
  headerAccent: string
  accentInk: string
  accentText: string
  primaryInk: string
  border: string
  focus: string
}

const LIGHT_INK = '#ffffff'
const DARK_INK = '#1a1a1a'
const NEUTRAL_PRIMARY = '#3f3f46'
const NEUTRAL_SECONDARY = '#f4f4f5'
const NEUTRAL_ACCENT = '#3f3f46'
const NEUTRAL_PAGE = '#f7f7f8'

type Rgb = { red: number; green: number; blue: number }

function parseHex(value: string): Rgb | null {
  const cleaned = safeBrandColour(value)
  if (!cleaned) return null
  const hex = cleaned.length === 4
    ? `#${cleaned[1]}${cleaned[1]}${cleaned[2]}${cleaned[2]}${cleaned[3]}${cleaned[3]}`
    : cleaned
  return {
    red: Number.parseInt(hex.slice(1, 3), 16),
    green: Number.parseInt(hex.slice(3, 5), 16),
    blue: Number.parseInt(hex.slice(5, 7), 16),
  }
}

function toHex({ red, green, blue }: Rgb) {
  return `#${[red, green, blue].map((channel) => Math.max(0, Math.min(255, Math.round(channel))).toString(16).padStart(2, '0')).join('')}`
}

function channelLuminance(channel: number) {
  const value = channel / 255
  return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
}

export function relativeLuminance(colour: string) {
  const rgb = parseHex(colour)
  if (!rgb) return 0
  return (0.2126 * channelLuminance(rgb.red)) + (0.7152 * channelLuminance(rgb.green)) + (0.0722 * channelLuminance(rgb.blue))
}

export function contrastRatio(first: string, second: string) {
  const lighter = Math.max(relativeLuminance(first), relativeLuminance(second))
  const darker = Math.min(relativeLuminance(first), relativeLuminance(second))
  return (lighter + 0.05) / (darker + 0.05)
}

export function contrastingInk(background: string) {
  return contrastRatio(background, LIGHT_INK) >= contrastRatio(background, DARK_INK) ? LIGHT_INK : DARK_INK
}

function mix(colour: Rgb, other: Rgb, otherRatio: number): Rgb {
  return {
    red: colour.red + ((other.red - colour.red) * otherRatio),
    green: colour.green + ((other.green - colour.green) * otherRatio),
    blue: colour.blue + ((other.blue - colour.blue) * otherRatio),
  }
}

function tintPrimary(primary: string) {
  const rgb = parseHex(primary)
  if (!rgb) return NEUTRAL_PAGE
  return toHex(mix(rgb, { red: 255, green: 255, blue: 255 }, 0.92))
}

export function readableAccentText(accent: string, background: string) {
  if (contrastRatio(accent, background) >= 4.5) return accent
  const accentRgb = parseHex(accent)
  const backgroundRgb = parseHex(background)
  if (!accentRgb || !backgroundRgb) return contrastingInk(background)
  const towards = relativeLuminance(background) > 0.5 ? { red: 17, green: 17, blue: 17 } : { red: 255, green: 255, blue: 255 }
  let mixed = accentRgb
  for (let step = 0; step < 10; step += 1) {
    mixed = mix(mixed, towards, 0.22)
    const next = toHex(mixed)
    if (contrastRatio(next, background) >= 4.5) return next
  }
  return contrastingInk(background)
}

function mutedOn(background: string, ink: string) {
  const inkRgb = parseHex(ink)
  const backgroundRgb = parseHex(background)
  if (!inkRgb || !backgroundRgb) return ink
  return toHex(mix(inkRgb, backgroundRgb, 0.28))
}

export function resolvePatientLinkTheme(branding?: PatientLinkBrandingInput | null): PatientLinkTheme {
  const enabled = branding?.patient_link_branding_enabled !== false
  const primary = enabled ? safeBrandColour(branding?.primary_colour) : ''
  const accent = enabled ? safeBrandColour(branding?.accent_colour) : ''
  const secondary = enabled ? safeBrandColour(branding?.secondary_colour) : ''
  const branded = Boolean(primary || accent || secondary)

  const resolvedPrimary = branded ? (primary || NEUTRAL_PRIMARY) : NEUTRAL_PRIMARY
  const resolvedAccent = branded ? (accent || NEUTRAL_ACCENT) : NEUTRAL_ACCENT
  const resolvedSecondary = branded ? (secondary || tintPrimary(resolvedPrimary)) : NEUTRAL_SECONDARY
  const page = branded ? resolvedSecondary : NEUTRAL_PAGE
  const surface = '#ffffff'
  const headerInk = contrastingInk(resolvedPrimary)
  const accentInk = contrastingInk(resolvedAccent)
  const text = contrastingInk(page) === LIGHT_INK ? LIGHT_INK : DARK_INK

  return {
    branded,
    primary: resolvedPrimary,
    secondary: resolvedSecondary,
    accent: resolvedAccent,
    page,
    surface,
    text,
    muted: mutedOn(page, text),
    headerInk,
    headerMuted: mutedOn(resolvedPrimary, headerInk),
    headerAccent: readableAccentText(resolvedAccent, resolvedPrimary),
    accentInk,
    accentText: readableAccentText(resolvedAccent, page),
    primaryInk: contrastingInk(resolvedPrimary),
    border: branded ? resolvedPrimary : '#d4d4d8',
    focus: resolvedAccent,
  }
}

export function patientLinkThemeStyle(theme: PatientLinkTheme) {
  return {
    '--patient-link-primary': theme.primary,
    '--patient-link-secondary': theme.secondary,
    '--patient-link-accent': theme.accent,
    '--patient-link-page': theme.page,
    '--patient-link-surface': theme.surface,
    '--patient-link-text': theme.text,
    '--patient-link-muted': theme.muted,
    '--patient-link-header-ink': theme.headerInk,
    '--patient-link-header-muted': theme.headerMuted,
    '--patient-link-header-accent': theme.headerAccent,
    '--patient-link-accent-ink': theme.accentInk,
    '--patient-link-accent-text': theme.accentText,
    '--patient-link-primary-ink': theme.primaryInk,
    '--patient-link-border': theme.border,
    '--patient-link-focus': theme.focus,
  }
}
