import { useMemo, useState } from 'react'
import { CloseIcon } from './icons'
import {
  STAFF_GREETING_DISMISS_KEY,
  formatStaffGreeting,
  pickStaffMotivation,
} from '../lib/greeting'
import { useNow } from '../lib/useNow'

type StaffGreetingProps = {
  firstName: string
  timeZone: string
}

function readDismissed() {
  try {
    return window.sessionStorage.getItem(STAFF_GREETING_DISMISS_KEY) === '1'
  } catch {
    return false
  }
}

export function StaffGreeting({ firstName, timeZone }: StaffGreetingProps) {
  const now = useNow(60_000)
  const [dismissed, setDismissed] = useState(readDismissed)
  const motivation = useMemo(() => pickStaffMotivation(), [])
  const greeting = formatStaffGreeting(firstName, new Date(now), timeZone)

  if (dismissed) return null

  return (
    <aside className="staff-greeting" aria-label="Welcome note">
      <div>
        <strong>{greeting}</strong>
        <p>{motivation}</p>
      </div>
      <button
        type="button"
        aria-label="Dismiss greeting"
        title="Dismiss"
        onClick={() => {
          try {
            window.sessionStorage.setItem(STAFF_GREETING_DISMISS_KEY, '1')
          } catch {
            // Session storage can be unavailable; still hide for this view.
          }
          setDismissed(true)
        }}
      >
        <CloseIcon size={14} />
      </button>
    </aside>
  )
}
