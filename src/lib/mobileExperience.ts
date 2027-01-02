export const MOBILE_LAYOUT_STORAGE_KEY = 'allidesk:layout-preference'
export const MOBILE_VIEWPORT_MAX_PX = 767

export type LayoutPreference = 'auto' | 'full'

export type MobileExperienceInput = {
  isSuperAdmin: boolean
  isPracticeUser: boolean
  viewportWidth: number
  isStandalone: boolean
  preference: LayoutPreference
}

export function readLayoutPreference(storage?: Pick<Storage, 'getItem'> | null): LayoutPreference {
  try {
    return storage?.getItem(MOBILE_LAYOUT_STORAGE_KEY) === 'full' ? 'full' : 'auto'
  } catch {
    return 'auto'
  }
}

export function writeLayoutPreference(
  preference: LayoutPreference,
  storage?: Pick<Storage, 'setItem' | 'removeItem'> | null,
) {
  try {
    if (!storage) return
    if (preference === 'full') {
      storage.setItem(MOBILE_LAYOUT_STORAGE_KEY, 'full')
      return
    }
    storage.removeItem(MOBILE_LAYOUT_STORAGE_KEY)
  } catch {
    // Ignore private-mode storage failures; the session still follows the live choice.
  }
}

export function isStandaloneDisplayMode(input: {
  matchMediaStandalone?: boolean
  navigatorStandalone?: boolean
}): boolean {
  return Boolean(input.matchMediaStandalone || input.navigatorStandalone)
}

export function shouldUseMobileExperience(input: MobileExperienceInput): boolean {
  if (input.isSuperAdmin || !input.isPracticeUser) return false
  if (input.preference === 'full') return false
  return input.viewportWidth <= MOBILE_VIEWPORT_MAX_PX || input.isStandalone
}

export function canReturnToMobileExperience(input: Omit<MobileExperienceInput, 'preference'>): boolean {
  if (input.isSuperAdmin || !input.isPracticeUser) return false
  return input.viewportWidth <= MOBILE_VIEWPORT_MAX_PX || input.isStandalone
}

export function readBrowserStandalone(): boolean {
  if (typeof window === 'undefined') return false
  const mediaStandalone = typeof window.matchMedia === 'function'
    && window.matchMedia('(display-mode: standalone)').matches
  const navigatorStandalone = Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone)
  return isStandaloneDisplayMode({
    matchMediaStandalone: mediaStandalone,
    navigatorStandalone,
  })
}

export function readBrowserViewportWidth(): number {
  if (typeof window === 'undefined') return 1280
  return window.innerWidth
}
