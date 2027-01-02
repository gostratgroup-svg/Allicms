import App from '../App'
import { useAuth } from '../auth/AuthContext'
import { MobileApp } from './MobileApp'
import { useMobileExperience } from '../hooks/useMobileExperience'

export function PracticeExperience() {
  const { profile, activeRole } = useAuth()
  const isSuperAdmin = Boolean(profile?.is_super_admin) || activeRole === 'super_admin'
  const isPracticeUser = Boolean(activeRole && ['admin', 'therapist', 'receptionist', 'finance'].includes(activeRole))
  const experience = useMobileExperience({ isSuperAdmin, isPracticeUser })

  if (experience.useMobile) {
    return <MobileApp onOpenFullSite={experience.openFullSite} />
  }

  return (
    <>
      {experience.preference === 'full' && experience.canReturnToMobile && (
        <div className="mobile-full-site-banner">
          <span>You are viewing the full site on this device.</span>
          <button type="button" onClick={experience.openMobileView}>Back to mobile view</button>
        </div>
      )}
      <App />
    </>
  )
}
