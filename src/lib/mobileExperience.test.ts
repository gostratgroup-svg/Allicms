import assert from 'node:assert/strict'
import test from 'node:test'
import {
  canReturnToMobileExperience,
  isStandaloneDisplayMode,
  readLayoutPreference,
  shouldUseMobileExperience,
  writeLayoutPreference,
  MOBILE_LAYOUT_STORAGE_KEY,
} from './mobileExperience.ts'

const practicePhone = {
  isSuperAdmin: false,
  isPracticeUser: true,
  viewportWidth: 390,
  isStandalone: false,
  preference: 'auto' as const,
}

test('practice users on a narrow phone get the mobile shell', () => {
  assert.equal(shouldUseMobileExperience(practicePhone), true)
})

test('practice users in standalone display mode get the mobile shell even on a wide screen', () => {
  assert.equal(shouldUseMobileExperience({
    ...practicePhone,
    viewportWidth: 1024,
    isStandalone: true,
  }), true)
})

test('laptops and desktops keep the existing layout', () => {
  assert.equal(shouldUseMobileExperience({
    ...practicePhone,
    viewportWidth: 1280,
  }), false)
  assert.equal(shouldUseMobileExperience({
    ...practicePhone,
    viewportWidth: 768,
  }), false)
})

test('Super Admin always stays on the desktop console', () => {
  assert.equal(shouldUseMobileExperience({
    ...practicePhone,
    isSuperAdmin: true,
    isPracticeUser: false,
  }), false)
  assert.equal(shouldUseMobileExperience({
    ...practicePhone,
    isSuperAdmin: true,
    isStandalone: true,
  }), false)
})

test('the full-site override wins on a phone or installed app', () => {
  assert.equal(shouldUseMobileExperience({
    ...practicePhone,
    preference: 'full',
  }), false)
  assert.equal(shouldUseMobileExperience({
    ...practicePhone,
    viewportWidth: 1024,
    isStandalone: true,
    preference: 'full',
  }), false)
})

test('unsigned or non-practice sessions do not get the mobile shell', () => {
  assert.equal(shouldUseMobileExperience({
    ...practicePhone,
    isPracticeUser: false,
  }), false)
})

test('a phone that chose the full site can return to the mobile view', () => {
  assert.equal(canReturnToMobileExperience(practicePhone), true)
  assert.equal(canReturnToMobileExperience({
    ...practicePhone,
    viewportWidth: 1280,
  }), false)
  assert.equal(canReturnToMobileExperience({
    ...practicePhone,
    isSuperAdmin: true,
    isPracticeUser: false,
  }), false)
})

test('standalone detection accepts display-mode or iOS navigator.standalone', () => {
  assert.equal(isStandaloneDisplayMode({ matchMediaStandalone: true }), true)
  assert.equal(isStandaloneDisplayMode({ navigatorStandalone: true }), true)
  assert.equal(isStandaloneDisplayMode({}), false)
})

test('layout preference is stored per device and cleared when returning to mobile', () => {
  const store = new Map<string, string>()
  const storage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => { store.set(key, value) },
    removeItem: (key: string) => { store.delete(key) },
  }

  assert.equal(readLayoutPreference(storage), 'auto')
  writeLayoutPreference('full', storage)
  assert.equal(store.get(MOBILE_LAYOUT_STORAGE_KEY), 'full')
  assert.equal(readLayoutPreference(storage), 'full')
  writeLayoutPreference('auto', storage)
  assert.equal(readLayoutPreference(storage), 'auto')
})
