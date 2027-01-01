import { FinanceIcon } from './icons'

export function NavIcon({ icon }: { icon: string }) {
  const commonProps = {
    width: 22,
    height: 22,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.9,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
  }

  if (icon === 'home') {
    return (
      <svg {...commonProps}>
        <path d="M4.5 10.7 12 4.4l7.5 6.3" />
        <path d="M6.8 9.4v9.4h10.4V9.4" />
        <path d="M10 18.8v-5h4v5" />
      </svg>
    )
  }

  if (icon === 'blocks') {
    return (
      <svg {...commonProps}>
        <rect x="4.4" y="4.4" width="6.1" height="6.1" rx="1.4" />
        <rect x="13.5" y="4.4" width="6.1" height="6.1" rx="1.4" />
        <rect x="4.4" y="13.5" width="6.1" height="6.1" rx="1.4" />
        <rect x="13.5" y="13.5" width="6.1" height="6.1" rx="1.4" />
      </svg>
    )
  }

  if (icon === 'person') {
    return (
      <svg {...commonProps}>
        <circle cx="12" cy="8" r="3.1" />
        <path d="M5.6 19.4c.6-3.4 3-5.3 6.4-5.3s5.8 1.9 6.4 5.3" />
      </svg>
    )
  }

  if (icon === 'coins') {
    return <FinanceIcon />
  }

  if (icon === 'resources') {
    return (
      <svg {...commonProps}>
        <path d="M5 7.2h9.2a2 2 0 0 1 2 2V19H7a2 2 0 0 1-2-2V7.2Z" />
        <path d="M8.2 7.2V5.8A1.8 1.8 0 0 1 10 4h8.2A1.8 1.8 0 0 1 20 5.8V16" />
        <path d="M8.4 11h5.2" />
        <path d="M8.4 14.2h5.2" />
      </svg>
    )
  }

  if (icon === 'platform-dashboard') {
    return (
      <svg {...commonProps}>
        <rect x="4" y="5" width="16" height="14" rx="2.2" />
        <path d="M8 15v-4" />
        <path d="M12 15V9" />
        <path d="M16 15v-2" />
      </svg>
    )
  }

  if (icon === 'platform-tenants') {
    return (
      <svg {...commonProps}>
        <path d="M5 19V8.4L12 4l7 4.4V19" />
        <path d="M8.2 19v-7.4h7.6V19" />
        <path d="M9.5 8.8h5" />
      </svg>
    )
  }

  if (icon === 'platform-subscriptions') {
    return (
      <svg {...commonProps}>
        <rect x="4" y="6" width="16" height="12" rx="2.2" />
        <path d="M4 10h16" />
        <path d="M7.5 15h4.8" />
        <path d="M15.7 15h.8" />
      </svg>
    )
  }

  if (icon === 'platform-support') {
    return (
      <svg {...commonProps}>
        <path d="M6.2 14.5a6.2 6.2 0 1 1 11.6 0" />
        <path d="M5.2 14.2v-2.4h2.5v4.8H5.9a.7.7 0 0 1-.7-.7v-1.7Z" />
        <path d="M18.8 14.2v-2.4h-2.5v4.8h1.8a.7.7 0 0 0 .7-.7v-1.7Z" />
        <path d="M16.4 16.6c-.7 1.4-2 2.1-4.4 2.1" />
      </svg>
    )
  }

  if (icon === 'platform-health') {
    return (
      <svg {...commonProps}>
        <path d="M4 12h3.2l1.6-4.5 3 9 2.4-6.1 1.4 1.6H20" />
        <path d="M5 19h14" />
      </svg>
    )
  }

  if (icon === 'help') {
    return (
      <svg {...commonProps}>
        <circle cx="12" cy="12" r="8.2" />
        <path d="M9.6 9.4a2.5 2.5 0 1 1 3.5 2.3c-.8.4-1.3 1-1.3 1.9" />
        <path d="M12 16.8h.01" />
      </svg>
    )
  }

  if (icon === 'platform-config') {
    return (
      <svg {...commonProps}>
        <path d="M5 7h14" />
        <path d="M5 12h14" />
        <path d="M5 17h14" />
        <circle cx="9" cy="7" r="1.7" />
        <circle cx="15" cy="12" r="1.7" />
        <circle cx="11" cy="17" r="1.7" />
      </svg>
    )
  }

  return (
    <svg {...commonProps}>
      <path d="M9.7 4.3 10.4 2h3.2l.7 2.3 2.1.9 2.1-1.1 2.3 2.3-1.1 2.1.9 2.1 2.3.7v3.2l-2.3.7-.9 2.1 1.1 2.1-2.3 2.3-2.1-1.1-2.1.9-.7 2.3h-3.2l-.7-2.3-2.1-.9-2.1 1.1-2.3-2.3 1.1-2.1-.9-2.1-2.3-.7v-3.2l2.3-.7.9-2.1-1.1-2.1 2.3-2.3 2.1 1.1 2.1-.9Z" />
      <circle cx="12" cy="12" r="3.2" />
    </svg>
  )
}

export function getRouteIcon(path: string) {
  if (path === '/overview') return 'home'
  if (path === '/bookings') return 'blocks'
  if (path === '/patients') return 'person'
  if (path === '/finance') return 'coins'
  if (path === '/resources') return 'resources'
  if (path === '/settings') return 'gear'
  if (path === '/practice') return 'blocks'
  return 'blocks'
}
