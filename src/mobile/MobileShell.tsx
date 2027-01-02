import type { ReactNode } from 'react'
import { NavLink } from 'react-router-dom'
import type { MobileTab } from '../lib/mobileDeepLinks'

const tabs: Array<{ id: MobileTab; label: string; to: string }> = [
  { id: 'today', label: 'Today', to: '/overview' },
  { id: 'calendar', label: 'Calendar', to: '/bookings' },
  { id: 'patients', label: 'Patients', to: '/patients' },
  { id: 'more', label: 'More', to: '/more' },
]

export function MobileShell({
  tab,
  children,
  hideTabs = false,
}: {
  tab: MobileTab
  children: ReactNode
  hideTabs?: boolean
}) {
  return (
    <div className="mobile-shell">
      <div className="mobile-shell-body">{children}</div>
      {!hideTabs && (
        <nav className="mobile-tabbar" aria-label="Mobile">
          {tabs.map((item) => (
            <NavLink
              key={item.id}
              to={item.to}
              className={tab === item.id ? 'active' : ''}
            >
              <span className={`mobile-tab-icon mobile-tab-${item.id}`} aria-hidden="true" />
              <span>{item.label}</span>
            </NavLink>
          ))}
        </nav>
      )}
    </div>
  )
}

export function MobileHeader({
  title,
  subtitle,
  action,
  onBack,
}: {
  title: string
  subtitle?: string
  action?: ReactNode
  onBack?: () => void
}) {
  return (
    <header className="mobile-header">
      <div className="mobile-header-copy">
        {onBack && (
          <button type="button" className="mobile-back" onClick={onBack}>
            Back
          </button>
        )}
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {action}
    </header>
  )
}

export function MobilePill({ pill }: { pill: 'upcoming' | 'checked_in' | 'done' | 'needs_wrap_up' }) {
  const labels = {
    upcoming: 'Upcoming',
    checked_in: 'Checked in',
    done: 'Done',
    needs_wrap_up: 'Needs wrap-up',
  }
  return <span className={`mobile-pill mobile-pill-${pill}`}>{labels[pill]}</span>
}
