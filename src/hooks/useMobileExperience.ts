import { useEffect, useMemo, useState } from 'react'
import {
  canReturnToMobileExperience,
  readBrowserStandalone,
  readBrowserViewportWidth,
  readLayoutPreference,
  shouldUseMobileExperience,
  writeLayoutPreference,
  type LayoutPreference,
} from '../lib/mobileExperience'

export function useMobileExperience(input: { isSuperAdmin: boolean; isPracticeUser: boolean }) {
  const [viewportWidth, setViewportWidth] = useState(readBrowserViewportWidth)
  const [isStandalone, setIsStandalone] = useState(readBrowserStandalone)
  const [preference, setPreference] = useState<LayoutPreference>(() => (
    typeof window === 'undefined' ? 'auto' : readLayoutPreference(window.localStorage)
  ))

  useEffect(() => {
    const update = () => {
      setViewportWidth(readBrowserViewportWidth())
      setIsStandalone(readBrowserStandalone())
    }
    update()
    window.addEventListener('resize', update)
    const media = window.matchMedia('(display-mode: standalone)')
    media.addEventListener?.('change', update)
    return () => {
      window.removeEventListener('resize', update)
      media.removeEventListener?.('change', update)
    }
  }, [])

  const snapshot = useMemo(() => ({
    isSuperAdmin: input.isSuperAdmin,
    isPracticeUser: input.isPracticeUser,
    viewportWidth,
    isStandalone,
    preference,
  }), [input.isPracticeUser, input.isSuperAdmin, isStandalone, preference, viewportWidth])

  return {
    useMobile: shouldUseMobileExperience(snapshot),
    canReturnToMobile: canReturnToMobileExperience(snapshot),
    preference,
    openFullSite: () => {
      writeLayoutPreference('full', window.localStorage)
      setPreference('full')
    },
    openMobileView: () => {
      writeLayoutPreference('auto', window.localStorage)
      setPreference('auto')
    },
  }
}
