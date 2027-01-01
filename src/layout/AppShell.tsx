import type { ReactNode } from 'react'

type AppShellProps = {
  sidebar: ReactNode
  topbar: ReactNode
  children: ReactNode
  overlay?: ReactNode
  modals?: ReactNode
}

type SidebarProps = {
  children: ReactNode
}

type TopbarProps = {
  title: string
  titleAddon?: ReactNode
  actions?: ReactNode
}

type MainContentProps = {
  children: ReactNode
}

export function AppShell({ sidebar, topbar, children, overlay, modals }: AppShellProps) {
  return (
    <div className="app-shell">
      <aside className="sidebar">{sidebar}</aside>
      <main>
        {topbar}
        {children}
      </main>
      {overlay}
      {modals}
    </div>
  )
}

export function Sidebar({ children }: SidebarProps) {
  return <>{children}</>
}

export function Topbar({ title, titleAddon, actions }: TopbarProps) {
  return (
    <header className="topbar">
      <div className="topbar-heading">
        <h1>{title}</h1>
        {titleAddon}
      </div>
      {actions}
    </header>
  )
}

export function MainContent({ children }: MainContentProps) {
  return <>{children}</>
}
