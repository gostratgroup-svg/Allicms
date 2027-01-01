import assert from 'node:assert/strict'
import test from 'node:test'
import {
  contrastRatio,
  contrastingInk,
  readableAccentText,
  resolvePatientLinkTheme,
} from './patientLinkBranding.ts'

test('practice branding uses the supplied primary, secondary and accent colours', () => {
  const theme = resolvePatientLinkTheme({
    primary_colour: '#181818',
    secondary_colour: '#E8E8E8',
    accent_colour: '#78F0C0',
    patient_link_branding_enabled: true,
  })
  assert.equal(theme.branded, true)
  assert.equal(theme.primary, '#181818')
  assert.equal(theme.secondary, '#E8E8E8')
  assert.equal(theme.accent, '#78F0C0')
  assert.equal(theme.page, '#E8E8E8')
  assert.equal(theme.headerInk, '#ffffff')
  assert.equal(theme.accentInk, '#1a1a1a')
  assert.ok(contrastRatio(theme.headerInk, theme.primary) >= 4.5)
  assert.ok(contrastRatio(theme.accentInk, theme.accent) >= 4.5)
  assert.ok(contrastRatio(theme.accentText, theme.page) >= 4.5)
  assert.ok(contrastRatio(theme.headerAccent, theme.primary) >= 4.5)
})

test('missing secondary falls back to a light tint of the primary colour', () => {
  const theme = resolvePatientLinkTheme({
    primary_colour: '#181818',
    accent_colour: '#78F0C0',
  })
  assert.equal(theme.branded, true)
  assert.notEqual(theme.page.toLowerCase(), '#181818')
  assert.ok(contrastRatio(theme.text, theme.page) >= 4.5)
})

test('disabled or missing branding uses a neutral light theme', () => {
  const disabled = resolvePatientLinkTheme({
    primary_colour: '#181818',
    secondary_colour: '#E8E8E8',
    accent_colour: '#78F0C0',
    patient_link_branding_enabled: false,
  })
  const missing = resolvePatientLinkTheme({})
  assert.equal(disabled.branded, false)
  assert.equal(missing.branded, false)
  assert.equal(disabled.page, missing.page)
  assert.equal(contrastingInk('#181818'), '#ffffff')
  assert.equal(contrastingInk('#78F0C0'), '#1a1a1a')
  assert.ok(contrastRatio(readableAccentText('#78F0C0', '#E8E8E8'), '#E8E8E8') >= 4.5)
})
