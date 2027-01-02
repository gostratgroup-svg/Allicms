import { useEffect, useState } from 'react'
import { NavLink } from 'react-router-dom'
import { NavIcon, getRouteIcon } from '../components/NavIcon'
import { SidebarPracticeClock } from '../components/SidebarPracticeClock'
import { UserAccountMenu } from '../components/UserAccountMenu'
import { hasUnseenWhatsNew, whatsNewStorageKey } from '../help/whatsNew'
import { whatsNewFeed } from '../help/whatsNewFeed'
import type { AppRoute } from '../routes/appRoutes'
import { Sidebar } from './AppShell'

export const practiceNavigationItems = [
  { path: '/practice/profile', label: 'Practice Setup' },
  { path: '/practice/report', label: 'Practice Report' },
]

type PracticeSidebarProps = {
  pathname: string
  routes: Array<Pick<AppRoute, 'path' | 'label'>>
  practiceItems?: Array<{ path: string; label: string }>
  practiceName: string
  timeZone: string
  displayName: string
  email?: string
  roleLabel: string
  workspaceName: string
  onLogout: () => void
  hrefForPath?: (path: string) => string
  defaultPracticeOpen?: boolean
  userId?: string | null
  helpHref?: string
}

export function PracticeSidebar({
  pathname,
  routes,
  practiceItems = practiceNavigationItems,
  practiceName,
  timeZone,
  displayName,
  email,
  roleLabel,
  workspaceName,
  onLogout,
  hrefForPath,
  defaultPracticeOpen = false,
  userId = null,
  helpHref = '/help/support',
}: PracticeSidebarProps) {
  const practiceNavigationActive = practiceItems.some((item) => item.path === pathname) || pathname === '/practice' || pathname.startsWith('/practice/')
  const [practiceNavigationOpen, setPracticeNavigationOpen] = useState(
    () => defaultPracticeOpen || practiceNavigationActive || pathname === '/finance/price-lists' || pathname === '/settings',
  )

  useEffect(() => {
    if (practiceNavigationActive) setPracticeNavigationOpen(true)
  }, [practiceNavigationActive])

  const hrefFor = (path: string) => hrefForPath?.(path) ?? path
  const helpActive = pathname === '/help' || pathname.startsWith('/help/')
  const [showWhatsNewDot, setShowWhatsNewDot] = useState(false)

  useEffect(() => {
    if (!userId) {
      setShowWhatsNewDot(false)
      return
    }
    const refreshDot = () => {
      const lastSeenAt = window.localStorage.getItem(whatsNewStorageKey(userId))
      setShowWhatsNewDot(hasUnseenWhatsNew(whatsNewFeed.entries, lastSeenAt))
    }
    refreshDot()
    window.addEventListener('allidesk-whats-new-seen', refreshDot)
    return () => window.removeEventListener('allidesk-whats-new-seen', refreshDot)
  }, [pathname, userId])

  return (
    <Sidebar>
      <div className="brand">
        <img src="/assets/AlliDesk_Main_App_logo.png" alt="AlliDesk" className="brand-logo" />
      </div>

      <nav className="main-nav" aria-label="Main navigation">
        {routes.map((item) => item.path === '/practice' ? (
          <div className={`practice-nav-section${practiceNavigationActive ? ' active' : ''}`} key={item.path}>
            <button
              className={`practice-nav-toggle${practiceNavigationActive ? ' active' : ''}`}
              type="button"
              aria-expanded={practiceNavigationOpen}
              aria-controls="practice-navigation-submenu"
              onClick={() => setPracticeNavigationOpen((current) => !current)}
            >
              <span className="nav-icon" aria-hidden="true"><NavIcon icon={getRouteIcon(item.path)} /></span>
              <span>Practice</span>
              <span className="practice-nav-chevron" aria-hidden="true" />
            </button>
            {practiceNavigationOpen && (
              <div className="practice-subnav" id="practice-navigation-submenu">
                {practiceItems.map((child) => (
                  hrefForPath ? (
                    <a
                      className={pathname === child.path ? 'active' : ''}
                      href={hrefFor(child.path)}
                      aria-current={pathname === child.path ? 'page' : undefined}
                      key={child.path}
                    >
                      {child.label}
                    </a>
                  ) : (
                    <NavLink className={({ isActive }) => (isActive ? 'active' : '')} to={child.path} key={child.path}>
                      {child.label}
                    </NavLink>
                  )
                ))}
              </div>
            )}
          </div>
        ) : hrefForPath ? (
          <a
            className={pathname === item.path ? 'active' : ''}
            href={hrefFor(item.path)}
            aria-current={pathname === item.path ? 'page' : undefined}
            key={item.path}
          >
            <span className="nav-icon" aria-hidden="true">
              <NavIcon icon={getRouteIcon(item.path)} />
            </span>
            {item.label}
          </a>
        ) : (
          <NavLink className={({ isActive }) => (isActive ? 'active' : '')} to={item.path} key={item.path}>
            <span className="nav-icon" aria-hidden="true">
              <NavIcon icon={getRouteIcon(item.path)} />
            </span>
            {item.label}
          </NavLink>
        ))}
        {hrefForPath ? (
          <a
            className={helpActive ? 'active' : ''}
            href={hrefFor('/help')}
            aria-current={helpActive ? 'page' : undefined}
          >
            <span className="nav-icon" aria-hidden="true">
              <NavIcon icon="help" />
            </span>
            How it works
            {showWhatsNewDot && <span className="nav-new-dot" aria-label="New updates" />}
          </a>
        ) : (
          <NavLink className={helpActive ? 'active' : ''} to="/help" aria-current={helpActive ? 'page' : undefined}>
            <span className="nav-icon" aria-hidden="true">
              <NavIcon icon="help" />
            </span>
            How it works
            {showWhatsNewDot && <span className="nav-new-dot" aria-label="New updates" />}
          </NavLink>
        )}
      </nav>

      <div className="sidebar-footer">
        <SidebarPracticeClock practiceName={practiceName} timeZone={timeZone} />
        <UserAccountMenu
          displayName={displayName}
          email={email}
          roleLabel={roleLabel}
          workspaceName={workspaceName}
          helpHref={helpHref}
          onLogout={onLogout}
        />
      </div>
    </Sidebar>
  )
}
